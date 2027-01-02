//! Walks through the whole app with made-up ROMs and a stand-in for the web services.

use companion_core::card::{self, Item, State};
use companion_core::hash::{crc32, md5_hex, ra_hash};
use companion_core::layouts::Layout;
use companion_core::library::{Lists, PatchKind, PatchOption, Status};
use companion_core::net::{DatRom, Net, RaGame};
use companion_core::offers::Included;
use companion_core::popular::popular;
use companion_core::rom::{each_in_archive, read_rom, MAX_ROM};
use companion_core::scan::{drop_ignored, missing_note, scan, Rom};
use companion_core::store::Store;
use companion_core::copies::{self, Origin};
use companion_core::{maker, store, updates, Job};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Duration;

const NO: AtomicBool = AtomicBool::new(false);

fn job(cancel: &AtomicBool) -> Job<'_> {
    Job { cancel, report: &|_, _| {} }
}

/// Repeatable filler that looks nothing like a real game.
fn noise(seed: u64, len: usize) -> Vec<u8> {
    let mut x = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
    (0..len)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            x as u8
        })
        .collect()
}

fn ines(body: &[u8]) -> Vec<u8> {
    [b"NES\x1a\x02\x01\0\0\0\0\0\0\0\0\0\0", body].concat()
}

fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut w = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, data) in files {
        w.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
        w.write_all(data).unwrap();
    }
    w.finish().unwrap().into_inner()
}

/// The simplest valid BPS: the whole result is stored in the patch.
fn bps(source: &[u8], target: &[u8]) -> Vec<u8> {
    let number = |mut n: usize, out: &mut Vec<u8>| loop {
        let x = (n & 0x7f) as u8;
        n >>= 7;
        if n == 0 {
            out.push(0x80 | x);
            return;
        }
        out.push(x);
        n -= 1;
    };
    let mut p = b"BPS1".to_vec();
    number(source.len(), &mut p);
    number(target.len(), &mut p);
    number(0, &mut p);
    number((target.len() - 1) << 2 | 1, &mut p);
    p.extend(target);
    p.extend(crc32(source).to_le_bytes());
    p.extend(crc32(target).to_le_bytes());
    p.extend(crc32(&p).to_le_bytes());
    p
}

fn ips(at: u32, data: &[u8]) -> Vec<u8> {
    let mut p = b"PATCH".to_vec();
    p.extend(&at.to_be_bytes()[1..]);
    p.extend((data.len() as u16).to_be_bytes());
    p.extend(data);
    p.extend(b"EOF");
    p
}

fn dat(name: &str, ext: &str, data: &[u8]) -> String {
    format!(
        "game (\n\tname \"{name}\"\n\trom ( name \"{name}.{ext}\" size {} crc {:08X} md5 {} )\n)\n",
        data.len(),
        crc32(data),
        md5_hex(data)
    )
}

/// Serves canned answers by path and query; everything else is a 404.
fn serve(pages: HashMap<String, Vec<u8>>) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let log = Arc::new(Mutex::new(Vec::new()));
    let seen = log.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut head = Vec::new();
            let mut byte = [0];
            while !head.ends_with(b"\r\n\r\n") && stream.read(&mut byte).unwrap_or(0) == 1 {
                head.push(byte[0]);
            }
            let line = String::from_utf8_lossy(&head).into_owned();
            let path = line.split_whitespace().nth(1).unwrap_or("").to_string();
            seen.lock().unwrap().push(path.clone());
            let (status, body) = if path.contains("y=wrong") {
                ("401 Unauthorized", b"{}".to_vec())
            } else {
                match pages.get(&path) {
                    Some(b) => ("200 OK", b.clone()),
                    None => ("404 Not Found", vec![]),
                }
            };
            let _ = write!(
                stream,
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(&body);
        }
    });
    (base, log)
}

const PATCHES: &str = "https://github.com/RetroAchievements/RAPatches/raw/main";

struct World {
    dir: tempfile::TempDir,
    net: Net,
    store: Store,
    log: Arc<Mutex<Vec<String>>>,
}

impl World {
    fn new() -> World {
        let dir = tempfile::tempdir().unwrap();
        let roms = dir.path().join("roms");
        let put = |path: &str, data: &[u8]| {
            let p = roms.join(path);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, data).unwrap();
        };

        // NES: an original, a hack made with an IPS patch, and a game nobody has heard of.
        let nes = ines(&noise(1, 32768));
        let mut nes_hack = nes.clone();
        nes_hack[1000..1004].copy_from_slice(b"HACK");
        put("nes/Test Quest (USA).zip", &zip_of(&[("Test Quest (USA).nes", &nes)]));
        put("nes/Garage Game.nes", &ines(&noise(2, 16384)));
        // SNES: stored with a copier header the patch doesn't expect.
        let snes = noise(3, 65536);
        let mut snes_fr = snes.clone();
        snes_fr[5..8].copy_from_slice(b"FRA");
        put("snes/Test Land (Europe).smc", &[vec![0; 512], snes.clone()].concat());
        // N64: stored byte-swapped.
        let n64 = [vec![0x80, 0x37, 0x12, 0x40], noise(4, 4092)].concat();
        let mut n64_hack = n64.clone();
        n64_hack[100] ^= 1;
        let mut v64 = n64.clone();
        v64.chunks_exact_mut(2).for_each(|c| c.reverse());
        put("n64/Test Kart (USA).v64", &v64);
        // GBA: known, but without achievements. And one with another version supported.
        let quiet = noise(5, 4096);
        put("gba/Quiet Game (Japan).gba", &quiet);
        let wrong_rev = noise(6, 4096);
        put("gba/Test Saga, The (Europe).gba", &wrong_rev);
        // Large systems are listed by name.
        put("psx/Test Racer (USA).chd", b"not read");
        put("psx/Two Tracks.cue", b"FILE \"Two Tracks.bin\" BINARY\n  TRACK 01 MODE2/2352\n");
        put("psx/Two Tracks.bin", b"track");
        // Systems the app leaves out.
        for folder in ["switch", "Switch 2", "3DS", "n3ds", "PS3"] {
            put(&format!("{folder}/Left Out.zip"), b"x");
            put(&format!("{folder}/Left Out.iso"), b"x");
        }
        put("switch/Left Out [0100].nsp", b"x");
        put("Left Out/PS3_GAME/USRDIR/EBOOT.BIN", b"x");
        put("nes/media/cover.png", b"x");
        put("mystery/thing.iso", b"x");
        put("nes/broken.zip", b"this is not a zip");

        let mut pages = HashMap::new();
        let d = |name: &str| format!("/dat/{}.dat", name.replace(' ', "%20"));
        let nin = "no-intro/Nintendo - ";
        pages.insert(d(&format!("{nin}Nintendo Entertainment System")), dat("Test Quest (USA)", "nes", &nes).into());
        pages.insert(d(&format!("{nin}Super Nintendo Entertainment System")), dat("Test Land (Europe)", "sfc", &snes).into());
        pages.insert(
            d(&format!("{nin}Nintendo 64")),
            (dat("Test Kart (USA)", "z64", &n64) + &dat("Absent Game (USA)", "z64", b"absent")).into(),
        );
        pages.insert(
            d(&format!("{nin}Game Boy Advance")),
            (dat("Quiet Game (Japan)", "gba", &quiet) + &dat("Test Saga, The (Europe)", "gba", &wrong_rev)).into(),
        );
        pages.insert(d("redump/Sony - PlayStation"), dat("Test Racer (USA)", "bin", b"?").into());

        let mut list = |console: u32, games: serde_json::Value| {
            pages.insert(format!("/api/API_GetGameList.php?y=good&i={console}&h=1"), games.to_string().into());
        };
        let g = |id: u32, title: &str, n: u32, hashes: &[String]| {
            serde_json::json!({"ID": id, "Title": title, "NumAchievements": n, "Hashes": hashes})
        };
        let h = |c: u32, d: &[u8]| ra_hash(c, d).unwrap();
        list(7, serde_json::json!([
            g(1, "Test Quest", 50, &[h(7, &nes)]),
            g(2, "~Hack~ Test Quest: Remix", 20, &[h(7, &nes_hack)]),
        ]));
        list(3, serde_json::json!([g(3, "Test Land", 10, &[h(3, &snes), h(3, &snes_fr)])]));
        list(2, serde_json::json!([
            g(4, "Test Kart", 10, &[h(2, &n64)]),
            g(5, "Test Kart [Subset - Time Trials]", 5, &[h(2, &n64_hack)]),
        ]));
        list(5, serde_json::json!([g(6, "The Test Saga", 10, &["00".repeat(16)])]));
        list(12, serde_json::json!([g(7, "Test Racer", 10, &[])]));

        pages.insert(
            "/v2/games?filter%5Bid%5D=4&include=achievementSets&page%5Bsize%5D=100".into(),
            serde_json::json!({
                "data": [{"type": "games", "id": "4", "attributes": {"title": "Test Kart"}, "relationships": {"achievementSets": {"data": [
                    {"type": "achievement-sets", "id": "70"}, {"type": "achievement-sets", "id": "71"},
                ]}}}],
                "included": [
                    {"type": "achievement-sets", "id": "70", "attributes": {"title": null, "types": [{"gameId": 4, "type": "core"}]}},
                    {"type": "achievement-sets", "id": "71", "attributes": {"title": "Time Trials", "types": [{"gameId": 4, "type": "bonus"}]}},
                ],
            })
            .to_string()
            .into(),
        );

        let mut hashes = |id: u32, rows: &[(&str, String, Option<&str>)]| {
            let rows: Vec<_> = rows
                .iter()
                .map(|(name, md5, url)| {
                    serde_json::json!({"Name": name, "MD5": md5, "Labels": [],
                        "PatchUrl": url.map(|u| format!("{PATCHES}/{u}"))})
                })
                .collect();
            pages.insert(
                format!("/api/API_GetGameHashes.php?y=good&i={id}"),
                serde_json::json!({ "Results": rows }).to_string().into(),
            );
        };
        hashes(1, &[("Test Quest (USA).nes", h(7, &nes), None)]);
        hashes(2, &[("Test Quest - Remix.nes", h(7, &nes_hack), Some("NES/Hacks/Test Quest/2-Remix.zip"))]);
        hashes(3, &[
            ("Test Land (Europe).sfc", h(3, &snes), None),
            ("Test Land (Fr).sfc", h(3, &snes_fr), Some("SNES/Translation/French/3-TestLand.zip")),
        ]);
        hashes(4, &[("Test Kart (USA).z64", h(2, &n64), None)]);
        hashes(5, &[
            ("Time Trials", h(2, &n64_hack), Some("N64/Subset/5-Time.zip")),
            ("Needs Absent", "11".repeat(16), Some("N64/Subset/5-Absent.zip")),
            ("Bad Result", "22".repeat(16), Some("N64/Subset/5-Time.zip")),
        ]);
        hashes(6, &[]);

        let mut patch = |path: &str, files: &[(&str, &[u8])]| {
            pages.insert(format!("/patches/main/{}", path.replace(' ', "%20")), zip_of(files));
        };
        let readme = format!("Use with:\r\n\r\n(No Intro)\r\nTest Quest (USA).nes\r\n{}\r\n{:08X}\r\n", md5_hex(&nes), crc32(&nes));
        patch("NES/Hacks/Test Quest/2-Remix.zip", &[
            ("Other version.ips", &ips(9, b"zzz")),
            ("Test Quest - Remix.ips", &ips(1000, b"HACK")),
            ("readme.txt", readme.as_bytes()),
        ]);
        patch("SNES/Translation/French/3-TestLand.zip", &[("Test Land (Fr).bps", &bps(&snes, &snes_fr))]);
        patch("N64/Subset/5-Time.zip", &[("Time Trials.bps", &bps(&n64, &n64_hack))]);
        patch("N64/Subset/5-Absent.zip", &[("x.bps", &bps(b"absent", b"present"))]);

        let files = ["NES/Hacks/Test Quest/2-Remix.zip", "SNES/Translation/French/3-TestLand.zip", "N64/Subset/5-Time.zip", "N64/Subset/5-Absent.zip", "README.md"];
        let tree: Vec<_> = files.iter().map(|f| serde_json::json!({ "path": f, "type": "blob" })).collect();
        pages.insert("/list".into(), serde_json::json!({ "tree": tree, "truncated": false }).to_string().into());

        let (base, log) = serve(pages);
        let mut net = Net::new();
        net.ra_base = format!("{base}/api");
        net.ra_v2_base = format!("{base}/v2");
        net.patch_list = format!("{base}/list");
        net.dat_base = format!("{base}/dat");
        net.patch_base = format!("{base}/patches");
        net.ra_gap = Duration::ZERO;
        let store = Store::open(dir.path().join("data")).unwrap();
        World { dir, net, store, log }
    }

    fn scan(&self, previous: Vec<Rom>) -> Vec<Rom> {
        scan(&[self.dir.path().join("roms")], previous, &job(&NO)).unwrap()
    }

    fn lists(&self, roms: &[Rom], key: Option<&str>) -> (Lists, Vec<String>) {
        Lists::load(&self.net, &self.store, roms, key, false, &job(&NO)).unwrap()
    }
}

fn names_in(zip: &Path) -> Vec<String> {
    let mut names = Vec::new();
    each_in_archive(zip, MAX_ROM, &|_| true, &mut |name, _| {
        names.push(name);
        Ok(())
    })
    .unwrap();
    names
}

fn snapshot(dir: &Path) -> Vec<(String, String)> {
    let mut all: Vec<_> = walkdir::WalkDir::new(dir)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
        .map(|e| (e.path().display().to_string(), md5_hex(&fs::read(e.path()).unwrap())))
        .collect();
    all.sort();
    all
}

#[test]
fn scan_patch_and_copy() {
    let w = World::new();
    let before = snapshot(&w.dir.path().join("roms"));
    let roms = w.scan(vec![]);
    let (lists, problems) = w.lists(&roms, Some("good"));
    assert_eq!(problems, Vec::<String>::new());
    let games = lists.games(&roms, &[]);
    let status = |title: &str| {
        let g = games.iter().find(|g| g.title == title).unwrap_or_else(|| panic!("{title} missing"));
        (g.system.as_str(), g.status, g.by_name)
    };
    assert_eq!(status("Test Quest"), ("nes", Status::Achievements, false));
    assert_eq!(status("Garage Game"), ("nes", Status::NotRecognised, false));
    assert_eq!(status("broken"), ("nes", Status::NotRecognised, false));
    assert_eq!(status("Test Land"), ("snes", Status::Achievements, false));
    assert_eq!(status("Test Kart"), ("n64", Status::Achievements, false));
    assert_eq!(status("Quiet Game"), ("gba", Status::NoAchievements, false));
    assert_eq!(status("The Test Saga"), ("gba", Status::OtherVersion, false));
    assert_eq!(status("Test Racer"), ("psx", Status::Unverified, true));
    assert_eq!(status("Two Tracks"), ("psx", Status::NotRecognised, false));
    assert_eq!(status("thing"), ("mystery", Status::NotRecognised, false));
    assert_eq!(games.len(), 10, "tracks and pictures aren't games");

    // Four ways in: IPS found through its readme, BPS past a copier header, N64 byte order, wrong result.
    let offers = lists.offers().unwrap();
    let make = |file: &str, name: &str| {
        let offer = offers.iter().find(|o| o.file.ends_with(file)).unwrap();
        let options = lists.patches(offer, &w.net, &w.store, "good").unwrap();
        let o = options.iter().find(|o| o.name.starts_with(name)).unwrap().clone();
        let made = maker::make(&o, &roms, &lists, &w.net, &w.store, &job(&NO));
        (o, made)
    };
    let of = |game: u32| offers.iter().filter(|o| o.original == Some(game)).map(|o| (o.kind, o.name.as_str())).collect::<Vec<_>>();
    assert_eq!(of(1), [(PatchKind::Hack, "Test Quest: Remix")]);
    assert_eq!(of(3), [(PatchKind::Translation, "French")]);
    assert_eq!(of(4), [(PatchKind::Subset, "Time Trials (1)"), (PatchKind::Subset, "Time Trials (2)")]);
    // This one comes with the original, which is remembered. It can still be made, for older emulators.
    let included = |l: &Lists| l.offers().unwrap().iter().map(|o| o.included).collect::<Vec<_>>();
    assert_eq!(included(&lists), [None, None, Some(Included::Bonus), Some(Included::Bonus)]);
    assert_eq!(included(&Lists::cached(&w.net, &w.store, &roms)), included(&lists));
    assert_eq!(w.log.lock().unwrap().iter().filter(|p| p.starts_with("/v2/")).count(), 1);
    let (o, hack) = make("2-Remix.zip", "Test Quest - Remix");
    let (hack, remix) = (hack.unwrap(), o.clone());
    assert_eq!((hack.file.as_str(), hack.patch.as_str()), ("NES/Hacks/Test Quest/2-Remix.zip", "Test Quest - Remix"));
    assert_eq!(hack.path, w.dir.path().join("roms/nes/Test Quest - Remix.zip"));
    // The original is in a zip, so the copy is too, with the new name inside as well.
    assert_eq!(names_in(&hack.path), ["Test Quest - Remix.nes"]);
    assert!(read_rom(&hack.path, Some("Test Quest - Remix.nes")).unwrap().starts_with(b"NES\x1a"));
    let land = make("3-TestLand.zip", "Test Land (Fr)").1.unwrap();
    assert_eq!(ra_hash(3, &fs::read(&land.path).unwrap()).unwrap(), land.md5);
    // Launchers skip the tags, so the language is in the title too.
    assert_eq!(land.path.file_name().unwrap(), "Test Land - French (Fr).smc");
    let (_, kart) = make("5-Time.zip", "Time Trials");
    let kart = kart.unwrap();
    assert_eq!(kart.path.file_name().unwrap(), "Time Trials.z64");
    let source = roms.iter().find(|r| r.stem() == kart.made_from).unwrap();
    assert_eq!(kart.path, source.path.with_file_name("Time Trials.z64"));
    // The user has another file with the new name: it and the original stay as they are.
    let zipped = roms.iter().find(|r| r.stem() == hack.made_from).unwrap();
    assert!(zipped.path.ends_with("Test Quest (USA).zip"));
    let (zip, taken) = (fs::read(&zipped.path).unwrap(), hack.path.clone());
    let kept = fs::read(&taken).unwrap();
    fs::write(&taken, b"mine").unwrap();
    let again = |o: &PatchOption| maker::make(o, &roms, &lists, &w.net, &w.store, &job(&NO)).unwrap();
    let copy = again(&remix);
    assert_eq!(copy.path, taken.with_file_name("Test Quest - Remix (2).zip"));
    assert_eq!(names_in(&copy.path), ["Test Quest - Remix (2).nes"]);
    let inside = read_rom(&copy.path, Some("Test Quest - Remix (2).nes")).unwrap();
    assert_eq!(ra_hash(7, &inside).unwrap(), remix.md5);
    assert_eq!(again(&remix).path, copy.path, "making it again reuses the zip");
    // A patch listed under the original's own name still gives a copy with its own name.
    let same = again(&PatchOption { name: "Test Quest (USA).nes".into(), ..remix.clone() });
    assert_eq!(same.path, taken.with_file_name("Test Quest - Patched (USA).zip"));
    assert_eq!(names_in(&same.path), ["Test Quest - Patched (USA).nes"]);
    assert_eq!(fs::read(&taken).unwrap(), b"mine");
    assert_eq!(fs::read(&zipped.path).unwrap(), zip);
    // A new scan reads the zipped copy as the version RetroAchievements accepts.
    let found = w.scan(vec![]);
    let found = found.iter().find(|r| r.path == copy.path).unwrap();
    assert_eq!(found.ra_hash.as_ref(), Some(&remix.md5));
    for made in [&copy.path, &same.path] {
        fs::remove_file(made).unwrap();
    }
    fs::write(&taken, kept).unwrap();
    let absent = make("5-Absent.zip", "Needs Absent").1.unwrap_err().to_string();
    assert!(absent.contains("Absent Game (USA)"), "{absent}");
    let bad = make("5-Time.zip", "Bad Result").1.unwrap_err().to_string();
    assert!(bad.contains("thrown away"), "{bad}");
    assert_eq!(snapshot(&w.dir.path().join("roms")).len(), before.len() + 3, "failed attempts leave nothing behind");
    // Making the same game again reuses the file.
    assert_eq!(make("5-Time.zip", "Time Trials").1.unwrap().path, kart.path);

    // Copy originals and patched games to the card.
    let card = w.dir.path().join("card");
    fs::create_dir_all(card.join("ROMS/NES")).unwrap();
    let mut layout = Layout::default();
    layout.folders.insert("snes".into(), "SuperNES".into());
    let made = [hack, land, kart];
    let all = lists.games(&roms, &made);
    let copies: Vec<_> = all.iter().filter(|g| g.made_from.is_some()).collect();
    assert_eq!(copies.len(), 3);
    for copy in copies {
        let original = roms.iter().find(|r| Some(&r.id) == copy.original.as_ref()).unwrap();
        assert_eq!(Some(original.stem()), copy.made_from, "each copy knows its original");
    }
    let items = || -> Vec<Item> {
        all.iter()
            .map(|g| Item {
                id: g.id.clone(),
                title: g.title.clone(),
                system: g.system.clone(),
                path: g.path.clone().into(),
                careful: g.made_from.is_some(),
            })
            .collect()
    };
    let plan = card::plan(items(), &card, &layout).unwrap();
    assert!(plan.items.iter().all(|i| i.state == State::New), "{:?}", plan.items);
    let report = card::copy(&plan, false, &job(&NO)).unwrap();
    assert_eq!((report.copied, report.failed.len(), report.there.len()), (13, 0, 13));
    for f in [
        "ROMS/NES/Test Quest (USA).zip",
        "ROMS/NES/Test Quest - Remix.zip",
        "ROMS/SuperNES/Test Land (Fr).sfc",
        "ROMS/psx/Two Tracks.bin",
    ] {
        // A case-insensitive disk accepts either spelling.
        assert!(card.join(f).is_file() || f.contains("(Fr)"), "{f} missing");
    }

    // Second time: nothing to do. A changed file is kept unless replacing is allowed.
    fs::write(card.join("ROMS/gba/Quiet Game (Japan).gba"), b"mine").unwrap();
    let plan = card::plan(items(), &card, &layout).unwrap();
    let report = card::copy(&plan, false, &job(&NO)).unwrap();
    assert_eq!((report.copied, report.already_there, report.kept.len()), (0, 12, 1));
    assert_eq!(fs::read(card.join("ROMS/gba/Quiet Game (Japan).gba")).unwrap(), b"mine");
    assert_eq!(card::copy(&plan, true, &job(&NO)).unwrap().copied, 1);

    // Removing: only a copy the app made, and only when the file is the one that was sent.
    let item = |title: &str| items().into_iter().find(|i| i.title == title).unwrap();
    assert!(card::remove(item("Quiet Game"), &card, &layout).is_err());
    let sent = card.join("ROMS/NES/Test Quest - Remix.zip");
    fs::write(&sent, b"mine").unwrap();
    card::remove(item("Test Quest: Remix"), &card, &layout).unwrap();
    assert!(sent.is_file(), "someone else's file stays");
    fs::copy(&made[0].path, &sent).unwrap();
    card::remove(item("Test Quest: Remix"), &card, &layout).unwrap();
    assert!(!sent.exists() && made[0].path.is_file());

    for m in &made {
        fs::remove_file(&m.path).unwrap();
    }
    assert_eq!(snapshot(&w.dir.path().join("roms")), before, "originals must never change");
}

#[test]
fn only_files_the_app_made_are_deleted() {
    let w = World::new();
    let roms = w.scan(vec![]);
    let (lists, _) = w.lists(&roms, Some("good"));
    let offers = lists.offers().unwrap();
    let make = |file: &str| {
        let offer = offers.iter().find(|o| o.file.ends_with(file)).unwrap();
        let option = lists.patches(offer, &w.net, &w.store, "good").unwrap().remove(0);
        maker::make(&option, &roms, &lists, &w.net, &w.store, &job(&NO)).unwrap()
    };

    // The app's own copies can go, also after making them again.
    let (zipped, plain) = (make("2-Remix.zip"), make("5-Time.zip"));
    let game = read_rom(&zipped.path, Some("Test Quest - Remix.nes")).unwrap();
    let mut list = vec![];
    for made in [&zipped, &plain] {
        copies::remember(&mut list, made.clone());
        assert!(made.is_ours());
    }
    copies::remember(&mut list, make("2-Remix.zip"));
    assert_eq!((list.len(), list[1].is_ours()), (2, true));
    assert!(lists.games(&roms, &list).iter().filter(|g| g.made_from.is_some()).all(|g| g.ours));

    // What version 0.1.0 remembered: a zip shows who made it, a game without one doesn't.
    let old = |made: &store::Made| {
        let mut saved = serde_json::to_value(made).unwrap();
        saved.as_object_mut().unwrap().remove("origin");
        serde_json::from_value::<store::Made>(saved).unwrap()
    };
    assert_eq!(old(&zipped).origin, Origin::Unknown);
    assert!(copies::remove(&old(&zipped)).is_err());
    assert_eq!(copies::origin_of(&zipped.path), zipped.origin);
    assert_eq!(copies::origin_of(&plain.path), Origin::User);

    // The user adds a save to the app's zip: now it holds something of theirs.
    let theirs = zip_of(&[("Test Quest - Remix.nes", &game), ("Test Quest - Remix.sav", b"save")]);
    fs::write(&zipped.path, &theirs).unwrap();
    assert!(copies::remove(&list[1]).is_err());
    assert_eq!(copies::origin_of(&zipped.path), Origin::User);
    assert_eq!(fs::read(&zipped.path).unwrap(), theirs);

    for made in [&zipped, &plain] {
        fs::remove_file(&made.path).unwrap();
        assert_eq!(copies::origin_of(&made.path), Origin::Unknown, "perhaps on a card that isn't in");
        assert!(copies::remove(made).is_ok(), "a file that is gone can be forgotten");
    }

    // The user had patched the games already: the app uses those files but never deletes them.
    let own = fs::read(w.dir.path().join("roms/n64/Test Kart (USA).v64")).unwrap();
    let mut own: Vec<u8> = own.chunks(2).flat_map(|c| [c[1], c[0]]).collect();
    own[100] ^= 1;
    fs::write(&zipped.path, &theirs).unwrap();
    fs::write(&plain.path, &own).unwrap();
    let mut list = vec![];
    for (file, path, data) in [("2-Remix.zip", &zipped.path, &theirs), ("5-Time.zip", &plain.path, &own)] {
        for _ in 0..2 {
            copies::remember(&mut list, make(file));
            let made = list.last().unwrap();
            assert_eq!((&made.path, &made.origin), (path, &Origin::User));
            assert!(copies::remove(made).is_err());
            assert!(copies::remove(&old(made)).is_err());
        }
        assert_eq!(&fs::read(path).unwrap(), data);
    }
    assert!(lists.games(&roms, &list).iter().all(|g| !g.ours));

    // A copy the app did write is deleted.
    fs::remove_file(&zipped.path).unwrap();
    let made = make("2-Remix.zip");
    copies::remove(&made).unwrap();
    assert!(!made.path.exists());
}

#[test]
fn rescans_are_quick_and_notice_changes() {
    let w = World::new();
    let first = w.scan(vec![]);
    let quest = w.dir.path().join("roms/nes/Garage Game.nes");
    let mut previous = first.clone();
    for r in &mut previous {
        r.ra_hash = Some("remembered".into());
    }
    fs::write(&quest, ines(&noise(9, 8192))).unwrap();
    let again = w.scan(previous);
    assert_eq!(again.len(), first.len());
    for r in &again {
        let remembered = r.ra_hash.as_deref() == Some("remembered");
        assert_eq!(remembered, r.path != quest && r.error.is_none(), "{}", r.path.display());
    }
}

#[test]
fn a_missing_folder_does_not_stop_the_others() {
    let dir = tempfile::tempdir().unwrap();
    let (home, card, away) = (dir.path().join("home"), dir.path().join("card"), dir.path().join("away"));
    // The card's folder sits inside another chosen folder in some setups.
    let inside = home.join("extra");
    for folder in [home.join("nes"), card.join("nes"), inside.join("nes")] {
        fs::create_dir_all(folder).unwrap();
    }
    let game = |folder: &Path, name: &str, seed| fs::write(folder.join("nes").join(name), ines(&noise(seed, 8192))).unwrap();
    game(&home, "Old.nes", 1);
    game(&home, "Deleted.nes", 2);
    game(&card, "On Card.nes", 3);
    game(&inside, "Inside.nes", 4);
    let roots = [home.clone(), card.clone(), inside.clone()];
    let look = |roots: &[PathBuf], previous| scan(roots, previous, &job(&NO)).unwrap();
    let names = |roms: &[Rom]| {
        let mut names: Vec<_> = roms.iter().map(Rom::file_name).collect();
        names.sort();
        names
    };
    let first = look(&roots, vec![]);
    assert_eq!(names(&first), ["Deleted.nes", "Inside.nes", "Old.nes", "On Card.nes"]);
    assert_eq!(missing_note(&roots), None);

    fs::rename(&card, &away).unwrap();
    fs::rename(&inside, dir.path().join("away too")).unwrap();
    fs::remove_file(home.join("nes/Deleted.nes")).unwrap();
    game(&home, "New.nes", 5);
    let without = look(&roots, first.clone());
    assert_eq!(names(&without), ["Inside.nes", "New.nes", "Old.nes", "On Card.nes"]);
    let on_card = |roms: &[Rom]| roms.iter().find(|r| r.path.starts_with(&card)).unwrap().ra_hash.clone();
    assert!(on_card(&without).is_some());
    assert_eq!(on_card(&without), on_card(&first), "still recognised");
    let note = missing_note(&roots).unwrap();
    assert!(note.contains(&format!("{}, {}", card.display(), inside.display())), "{note}");
    let note = missing_note(&roots[..2]).unwrap();
    assert!(note.starts_with(&format!("The folder {} can't", card.display())), "{note}");

    // Back again, with one game fewer.
    fs::rename(&away, &card).unwrap();
    fs::remove_file(card.join("nes/On Card.nes")).unwrap();
    assert_eq!(names(&look(&roots[..2], without.clone())), ["New.nes", "Old.nes"]);
    // Taken out of Settings while it is missing.
    assert_eq!(names(&look(&roots[..1], without)), ["New.nes", "Old.nes"]);
}

#[test]
fn left_out_systems_are_never_listed() {
    let w = World::new();
    let before = snapshot(&w.dir.path().join("roms"));
    let roms = w.scan(vec![]);
    assert!(roms.iter().all(|r| !r.path.to_string_lossy().contains("Left Out")));
    let own = scan(&[w.dir.path().join("roms/PS3")], vec![], &job(&NO)).unwrap();
    assert!(own.is_empty(), "also when chosen directly");

    // Entries an earlier version saved.
    let mut saved = roms.clone();
    for (rom, system) in saved.iter_mut().zip(["ps3", "3ds", "switch", "switch2"]) {
        rom.system = system.into();
    }
    drop_ignored(&mut saved);
    assert_eq!(saved.len(), roms.len() - 4);
    assert_eq!(snapshot(&w.dir.path().join("roms")), before, "files stay untouched");
}

#[test]
fn refreshing_lists_asks_at_most_once_a_day() {
    let w = World::new();
    let roms = w.scan(vec![]);
    let load = |fresh| Lists::load(&w.net, &w.store, &roms, Some("good"), fresh, &job(&NO)).unwrap();
    load(false);
    let asked = w.log.lock().unwrap().len();
    load(true);
    load(true);
    assert_eq!(w.log.lock().unwrap().len(), asked);
}

#[test]
fn a_refused_key_is_explained_and_never_leaked() {
    let w = World::new();
    let roms = w.scan(vec![]);
    let (lists, problems) = w.lists(&roms, Some("wrong"));
    assert_eq!(problems.len(), 1);
    assert!(problems[0].contains("didn't accept your API key"));
    assert_eq!(w.log.lock().unwrap().iter().filter(|p| p.contains("wrong")).count(), 1);
    let games = lists.games(&roms, &[]);
    assert_eq!(games.iter().find(|g| g.title == "Quiet Game").unwrap().status, Status::NotChecked);

    let mut offline = Net::new();
    offline.ra_base = "http://127.0.0.1:1/api".into();
    let error = format!("{:#}", offline.account("secret", "x").unwrap_err());
    assert!(!error.contains("secret"), "{error}");
}

#[test]
fn progress_is_read_in_pages_and_remembered() {
    let row = |id: usize| {
        serde_json::json!({"GameID": id, "Title": "G", "ConsoleName": "NES", "MaxPossible": 10,
            "NumAwarded": 4, "HighestAwardKind": null, "MostRecentAwardedDate": null})
    };
    let page = |ids: std::ops::Range<usize>| {
        serde_json::json!({"Total": 501, "Results": ids.map(row).collect::<Vec<_>>()}).to_string().into()
    };
    let unlock = |id: u32, date: &str| {
        serde_json::json!({"AchievementID": id, "Title": "T", "Points": 5, "HardcoreMode": 1,
            "GameID": 1, "Date": date})
    };
    let profile = r#"{"User":"Ann","ULID":"01U","TotalPoints":"90","TotalSoftcorePoints":3}"#;
    let (base, log) = serve(HashMap::from([
        ("/API_GetUserProfile.php?y=good&u=ann".into(), profile.into()),
        ("/API_GetUserProfile.php?y=good&u=01U".into(), profile.into()),
        ("/API_GetUserProfile.php?y=good&u=nobody".into(), b"[]".to_vec()),
        ("/API_GetUserCompletionProgress.php?y=good&u=01U&c=500&o=0".into(), page(0..500)),
        ("/API_GetUserCompletionProgress.php?y=good&u=01U&c=500&o=500".into(), page(500..501)),
        (
            "/API_GetGameInfoAndUserProgress.php?y=good&g=7&u=01U".into(),
            serde_json::json!({"Achievements": {
                "8": {"ID": 8, "Title": "Later", "Points": 5, "BadgeName": "08", "DisplayOrder": 2, "MemAddr": "0xH00"},
                "9": {"ID": 9, "Title": "First", "Points": 5, "BadgeName": "09", "DisplayOrder": 1,
                    "DateEarned": "2026-01-01 10:00:00", "MemAddr": "0xH00"},
            }})
            .to_string()
            .into(),
        ),
        (
            "/API_GetUserRecentAchievements.php?y=good&u=01U&m=43200".into(),
            serde_json::json!([unlock(1, "2026-01-01 10:00:00"), unlock(2, "2026-01-02 10:00:00")])
                .to_string()
                .into(),
        ),
    ]));
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().into()).unwrap();
    let mut net = Net::new();
    net.ra_base = base;
    net.ra_gap = Duration::ZERO;
    assert!(net.account("good", "nobody").is_err());
    let account = net.account("good", "ann").unwrap();
    assert_eq!((account.name.as_str(), account.ulid.as_str()), ("Ann", "01U"));
    let all = net.achievements(&store, "good", &account, false).unwrap();
    assert_eq!((all.points, all.softcore_points, all.games.len()), (90, 3, 501));
    assert_eq!(all.recent.iter().map(|u| u.id).collect::<Vec<_>>(), [2, 1]);
    let requests = log.lock().unwrap().len();
    assert_eq!(net.achievements(&store, "good", &account, true).unwrap(), all);
    assert_eq!(log.lock().unwrap().len(), requests, "remembered");

    let look = |earned| net.game_achievements(&store, "good", &account, 7, earned).unwrap();
    let list = look(1);
    assert_eq!(list.iter().map(|a| (a.id, a.date.is_some())).collect::<Vec<_>>(), [(9, true), (8, false)]);
    look(1);
    assert_eq!(log.lock().unwrap().len(), requests + 1);
    for file in walkdir::WalkDir::new(dir.path()).into_iter().flatten().filter(|f| f.file_type().is_file()) {
        assert!(!fs::read_to_string(file.path()).unwrap().contains("0xH00"), "trigger logic is never kept");
    }
}

#[test]
fn popular_games_come_from_one_request_per_system() {
    let game = |id: &str, title: &str, players: u32| {
        serde_json::json!({"type": "games", "id": id, "attributes": {"title": title, "playersTotal": players,
            "badgeUrl": "https://media.example/Images/012.png", "achievementsPublished": 9, "pointsTotal": 90}})
    };
    let page = |games: &[serde_json::Value]| serde_json::json!({ "data": games }).to_string().into_bytes();
    let at = |console: u32| format!("/games?filter%5BsystemId%5D={console}&sort=-playersTotal&page%5Bsize%5D=100");
    let mut pages: HashMap<String, Vec<u8>> = [2, 3, 4, 5, 6, 18].map(|c| (at(c), page(&[]))).into();
    pages.insert(at(7), page(&[game("1", "Test Mario", 900), game("2", "~Hack~ Test Mario", 800), game("3", "Test Quest", 700)]));
    pages.insert(at(4), page(&[game("4", "Pokemon Test Red | Pokemon Test Blue", 950)]));
    let (base, log) = serve(pages);
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().into()).unwrap();
    let mut net = Net::new();
    net.ra_v2_base = base;
    net.ra_gap = Duration::ZERO;
    for _ in 0..2 {
        let all = popular(&net, &store, "good", &Default::default());
        assert_eq!(all.problem, None);
        assert_eq!(all.series, ["Pokémon", "Mario"]);
        assert_eq!(all.games.iter().map(|g| (g.system, g.game.id)).collect::<Vec<_>>(), [("gb", 4), ("nes", 1), ("nes", 3)]);
        assert_eq!(all.games[0].game.title, "Pokemon Test Red / Pokemon Test Blue");
        assert_eq!((all.games[0].game.icon.as_str(), all.games[0].game.players), ("/Images/012.png", Some(950)));
    }
    let seen = log.lock().unwrap();
    assert_eq!(seen.len(), 7, "remembered");
    assert!(!seen.iter().any(|p| p.contains("good")), "the key is never part of an address");
}

#[test]
fn hacks_get_their_players_page_by_page() {
    let page = |ids: std::ops::Range<u32>| {
        let games = ids.map(|i| serde_json::json!({"id": i.to_string(), "attributes": {"title": "G", "playersTotal": 1000 - i}}));
        serde_json::json!({ "data": games.collect::<Vec<_>>() }).to_string().into_bytes()
    };
    let at = |n: &str| format!("/games?filter%5BsystemId%5D=7&sort=-playersTotal&page%5Bsize%5D=100{n}");
    let (two, three) = (at("&page%5Bnumber%5D=2"), at("&page%5Bnumber%5D=3"));
    let first = HashMap::from([(at(""), page(0..100)), (two.clone(), page(100..200))]);
    let (base, log) = serve(first.clone());
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().into()).unwrap();
    let mut net = Net::new();
    net.ra_v2_base = base;
    net.ra_gap = Duration::ZERO;
    let asked = || log.lock().unwrap().len();

    // Nothing is asked without a key. Then the third page fails, and what came before stays.
    let wanted = [5, 150, 250].into();
    assert!(net.players(&store, 7, None, &wanted).players.is_empty());
    assert_eq!(asked(), 0);
    let some = net.players(&store, 7, Some("good"), &wanted);
    assert_eq!((some.players, some.next), (HashMap::from([(5, 995), (150, 850)]), Some(3)));
    assert_eq!(asked(), 3);

    // The next time goes on from there, and after that nothing is asked again.
    let (base, log) = serve(HashMap::from([(three, page(200..250 + 1))]));
    net.ra_v2_base = base;
    for _ in 0..2 {
        let all = net.players(&store, 7, Some("good"), &wanted);
        assert_eq!((all.players.len(), all.players[&250], all.next), (3, 750, None));
    }
    assert_eq!(log.lock().unwrap().len(), 1);

    // No more pages than needed, and no endless list when every page is the same.
    let fresh = |pages| {
        let (base, log) = serve(pages);
        let dir = tempfile::tempdir().unwrap();
        let mut net = Net::new();
        net.ra_v2_base = base;
        net.ra_gap = Duration::ZERO;
        let store = Store::open(dir.path().into()).unwrap();
        move |wanted: &[u32]| {
            let _dir = &dir;
            let all = net.players(&store, 7, Some("good"), &wanted.iter().copied().collect());
            (all.players.len(), all.next, log.lock().unwrap().len())
        }
    };
    assert_eq!(fresh(first)(&[5]), (1, None, 1));
    assert_eq!(fresh(HashMap::from([(at(""), page(0..100)), (two, page(0..100))]))(&[5, 999]), (1, None, 2));
}

#[test]
fn series_still_show_without_the_player_counts() {
    let (base, log) = serve(HashMap::new());
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().into()).unwrap();
    let game = |id: u32, title: &str| {
        serde_json::json!({"id": id, "title": title, "achievements": 5, "points": 50, "icon": "", "hashes": []})
    };
    store.put("ra-games-7", &[game(1, "Test Mario"), game(3, "Test Quest")]).unwrap();
    let mut net = Net::new();
    net.ra_v2_base = base;
    net.ra_gap = Duration::ZERO;
    let all = popular(&net, &store, "good", &Default::default());
    assert!(all.problem.is_some());
    assert_eq!(all.games.iter().map(|g| (g.game.id, g.game.players)).collect::<Vec<_>>(), [(1, None)]);
    assert_eq!(log.lock().unwrap().len(), 1, "one failure is enough");
}

#[test]
fn pictures_are_kept_and_only_pictures_are_fetched() {
    let png = b"\x89PNG and so on".to_vec();
    let (base, log) = serve(HashMap::from([
        ("/Images/012.png".into(), png.clone()),
        ("/Images/bad.png".into(), b"<html>".to_vec()),
    ]));
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().into()).unwrap();
    let mut net = Net::new();
    net.media_base = base;
    for _ in 0..2 {
        assert_eq!(net.picture(&store, "/Images/012.png").unwrap(), png);
    }
    assert_eq!(log.lock().unwrap().len(), 1);
    for bad in ["/Images/bad.png", "/Images/../x.png", "/UserPic/x.png", "/Images/a/b.png", ""] {
        assert!(net.picture(&store, bad).is_err(), "{bad}");
    }
    assert_eq!(log.lock().unwrap().len(), 2);
}

#[test]
fn stopping_a_copy_leaves_no_partial_file() {
    let w = World::new();
    let card = w.dir.path().join("card");
    fs::create_dir_all(&card).unwrap();
    let item = Item {
        id: "x".into(),
        title: "x".into(),
        system: "snes".into(),
        path: w.dir.path().join("roms/snes/Test Land (Europe).smc"),
        careful: false,
    };
    let plan = card::plan(vec![item], &card, &Layout::default()).unwrap();
    let stop = AtomicBool::new(true);
    assert!(card::copy(&plan, false, &job(&stop)).unwrap().stopped);
    assert_eq!(snapshot(&card), []);
}

#[test]
fn every_emulator_link_may_be_opened() {
    let read = |path: &str| -> serde_json::Value {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        serde_json::from_slice(&fs::read(root.join(path)).unwrap()).unwrap()
    };
    let list = read("ui/src/emulators.json");
    let allowed = read("src-tauri/capabilities/default.json")["permissions"][2]["allow"].to_string();
    let links = list["emulators"].as_object().unwrap().values().map(|e| &e["url"]);
    for url in links.chain([&list["source"]]).map(|u| u.as_str().unwrap()) {
        let covered = url.starts_with("https://retroachievements.org/") || allowed.contains(&format!("\"{url}\""));
        assert!(covered, "{url}");
    }
    // The app can look for every emulator that it names.
    let known: Vec<_> = companion_core::emulators::PROGRAMS.iter().map(|(name, _)| *name).collect();
    for (name, e) in list["emulators"].as_object().unwrap() {
        let runs = e["runs"].to_string();
        assert_eq!(runs.contains("windows"), known.contains(&name.as_str()), "{name}");
        assert_eq!(runs.contains("android"), e["android"].is_array(), "{name}");
    }
}

#[test]
fn xdelta_patches_apply() {
    // Made by xdelta3 with its default settings, from the same made-up data as below.
    let patch = include_bytes!("data/nds.xdelta");
    let source = include_bytes!("data/source.bin");
    let work = tempfile::tempdir().unwrap();
    let out = companion_core::patch::apply(patch, source, work.path()).unwrap();
    assert_eq!(out.len(), 40500);
    assert_eq!(&out[100..120], b"TRANSLATED TEXT HERE");
    let mut wrong = source.to_vec();
    wrong[20000] ^= 1;
    assert!(companion_core::patch::apply(patch, &wrong, work.path()).is_err());
}

/// IPS and xDelta patches don't say which file they are for, and their readme may not either.
#[test]
fn patches_without_clues_are_tried_on_the_offered_game() {
    let usa = include_bytes!("data/source.bin").to_vec();
    let europe = noise(21, usa.len());
    let other = noise(22, usa.len());
    let mut hacked = usa.clone();
    hacked[1000..1004].copy_from_slice(b"HACK");
    let xdelta = include_bytes!("data/nds.xdelta");
    let work = tempfile::tempdir().unwrap();
    let translated = companion_core::patch::apply(xdelta, &usa, work.path()).unwrap();
    let h = |d: &[u8]| ra_hash(4, d).unwrap();

    let change = ips(1000, b"HACK");
    let needs = format!("Needs {:08X}", crc32(&usa));
    // More patches than the app would try on a guess.
    let spare: Vec<String> = (0..30).map(|n| format!("Blue {n:02}.ips")).collect();
    let wrong = ips(5, b"zzz");
    let mut many: Vec<(&str, &[u8])> = spare.iter().map(|n| (n.as_str(), wrong.as_slice())).collect();
    many.push(("Red.ips", &change));
    let (base, _) = serve(HashMap::from([
        ("/main/hack.zip".into(), zip_of(&[("Brown.ips", &change), ("readme.txt", b"Have fun")])),
        ("/main/named.zip".into(), zip_of(&[("Brown.ips", &change), ("readme.txt", needs.as_bytes())])),
        ("/main/many.zip".into(), zip_of(&many)),
        ("/main/french.zip".into(), zip_of(&[("Brown.xdelta", xdelta)])),
    ]));
    let mut net = Net::new();
    net.patch_base = base;
    let game = |id: u32, title: &str, hashes: Vec<String>| RaGame {
        id,
        title: title.into(),
        achievements: 10,
        points: 100,
        icon: String::new(),
        hashes,
    };
    let known = |name: &str, d: &[u8]| DatRom { game: name.into(), file: format!("{name}.gb"), crc: crc32(d) };
    let lists = Lists::from_parts(
        "gb",
        vec![known("Test Red (USA)", &usa), known("Test Red (Europe)", &europe), known("Test Gold (USA)", &other)],
        Some(vec![game(1, "Test Red", vec![h(&usa)]), game(2, "Test Gold", vec![h(&other)])]),
    );
    let option = |file: &str, original: u32, result: &[u8]| PatchOption {
        system: "gb".into(),
        game_id: 9,
        game_title: "Brown".into(),
        original: Some(original),
        md5: h(result),
        name: "Brown.gb".into(),
        url: format!("{PATCHES}/{file}"),
        file: format!("Game Boy/Hacks/Test Red/{file}"),
    };
    let try_with = |files: &[(&str, &[u8])], o: &PatchOption| {
        let dir = tempfile::tempdir().unwrap();
        let roms = dir.path().join("gb");
        fs::create_dir_all(&roms).unwrap();
        for (name, data) in files {
            fs::write(roms.join(name), data).unwrap();
        }
        let before = snapshot(&roms);
        let store = Store::open(dir.path().join("data")).unwrap();
        let found = scan(&[dir.path().into()], vec![], &job(&NO)).unwrap();
        let made = maker::make(o, &found, &lists, &net, &store, &job(&NO));
        if let Ok(m) = &made {
            assert_eq!(h(&fs::read(&m.path).unwrap()), o.md5);
            fs::remove_file(&m.path).unwrap();
        }
        assert_eq!(snapshot(&roms), before, "originals stay, and nothing else is left behind");
        made.map(|m| m.made_from).map_err(|e| e.to_string())
    };

    // The user's own file names give nothing away either.
    let all: &[(&str, &[u8])] = &[("a.gb", &other), ("b.gb", &europe), ("c.gb", &usa)];
    assert_eq!(try_with(all, &option("hack.zip", 1, &hacked)).unwrap(), "c");
    assert_eq!(try_with(all, &option("french.zip", 1, &translated)).unwrap(), "c");
    assert_eq!(try_with(all, &option("many.zip", 1, &hacked)).unwrap(), "c");

    // An IPS patch goes onto any file, so what comes out of the wrong one is never kept.
    let none = "None of your Game Boy games fit this patch";
    let without: &[(&str, &[u8])] = &[("a.gb", &other), ("b.gb", &europe)];
    assert_eq!(try_with(without, &option("hack.zip", 1, &hacked)).unwrap_err(), none);
    assert_eq!(try_with(without, &option("french.zip", 1, &translated)).unwrap_err(), none);
    assert_eq!(try_with(all, &option("hack.zip", 2, &hacked)).unwrap_err(), none);
    // The version that is missing is still named when the readme tells.
    let missing = try_with(without, &option("named.zip", 1, &hacked)).unwrap_err();
    assert!(missing.contains("needs “Test Red (USA)”"), "{missing}");
}

fn put(path: &Path, text: &str) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

#[test]
fn emulators_are_found_and_only_read() {
    use companion_core::emulators::{look_in, read, retroarch_on_android, systems_with, Places};
    let pc = tempfile::tempdir().unwrap();
    let at = |p: &str| pc.path().join(p);
    for exe in [
        "Emu/RetroArch/retroarch.exe",
        "Emu/RetroArch/uninstall.exe",
        "Emu/Duck/duckstation-qt-x64-ReleaseLTCG.exe",
        "Emu/Pcsx2/pcsx2-qt.exe",
        "Emu/Dolphin/Dolphin.exe",
        "Emu/Dolphin/DolphinTool.exe",
        "Emu/PPSSPP/PPSSPPWindows64.exe",
        "Emu/Flycast/flycast.exe",
        "Emu/BizHawk/EmuHawk.exe",
        "Emu/RANes/RANes64.exe",
        "Emu/Plain/Project64.exe",
        "Emu/Other/Project64.exe",
        "roms/nes/retroarch.exe",
        "a/b/c/d/e/skyemu.exe",
    ] {
        put(&at(exe), "");
    }
    put(
        &at("Emu/RetroArch/retroarch.cfg"),
        "cheevos_enable = \"true\"\ncheevos_username = \"SECRETNAME\"\ncheevos_token = \"SECRETTOKEN\"\n\
         cheevos_hardcore_mode_enable = \"false\"\nlibretro_directory = \":\\cores\"\n",
    );
    put(&at("Emu/RetroArch/cores/fceumm_libretro.dll"), "");
    put(&at("Emu/RetroArch/cores/unknown_libretro.dll"), "");
    put(&at("docs/DuckStation/settings.ini"), "[Main]\nEnabled = true\n[Cheevos]\nEnabled = false\nChallengeMode = true\nToken = SECRETTOKEN\n");
    put(&at("docs/PCSX2/inis/PCSX2.ini"), "[Achievements]\nEnabled = true\nUsername = SECRETNAME\n");
    put(&at("docs/PCSX2/inis/secrets.ini"), "[Achievements]\nToken = SECRETTOKEN\n");
    put(&at("roaming/Dolphin Emulator/Config/RetroAchievements.ini"), "[Achievements]\r\nEnabled = True\r\nApiToken = \r\n");
    put(&at("Emu/PPSSPP/memstick/PSP/SYSTEM/ppsspp.ini"), "\u{feff}[Achievements]\nAchievementsEnable = True\n");
    put(&at("Emu/Flycast/emu.cfg"), "[achievements]\nEnabled = yes\nHardcoreMode = no\nToken = SECRETTOKEN\n");
    put(&at("Emu/BizHawk/config.ini"), r#"{"RAUsername": "SECRETNAME", "RAToken": "SECRETTOKEN", "RAHardcoreMode": true}"#);
    put(&at("Emu/RANes/RAPrefs_RANes.cfg"), r#"{"Username": "SECRETNAME", "Token": "", "Hardcore Active": false}"#);
    put(&at("Emu/Other/RAPrefs_LunaProject64.cfg"), r#"{"Token": "SECRETTOKEN"}"#);
    let before: Vec<_> = files(pc.path());

    let until = std::time::Instant::now() + std::time::Duration::from_secs(20);
    let mut found = look_in(pc.path(), 4, &[at("roms")], until);
    found.sort();
    let names: Vec<_> = found.iter().map(|(n, _)| *n).collect();
    let all = ["BizHawk", "Dolphin", "DuckStation", "Flycast", "Luna's Project64", "PCSX2", "PPSSPP", "RANes", "RetroArch"];
    assert_eq!(names, all);

    let places = Places { documents: Some(at("docs")), roaming: Some(at("roaming")), ..Places::default() };
    let setups: Vec<_> = found.iter().map(|(n, folder)| read(n, folder, &places)).collect();
    let (yes, no) = (Some(true), Some(false));
    let state: Vec<_> = setups.iter().map(|s| (s.achievements, s.signed_in, s.hardcore)).collect();
    assert_eq!(state, [
        (yes, yes, yes), // BizHawk
        (yes, no, yes),  // Dolphin
        (no, yes, yes),  // DuckStation
        (yes, yes, no),  // Flycast
        (yes, yes, yes), // Luna's Project64
        (yes, yes, no),  // PCSX2
        (yes, no, yes),  // PPSSPP
        (yes, no, no),   // RANes
        (yes, yes, no),  // RetroArch
    ]);
    assert_eq!(setups[8].systems, Some(vec!["nes"]));
    assert!(!serde_json::to_string(&setups).unwrap().contains("SECRET"));
    assert_eq!(before, files(pc.path()), "emulator files must not change");

    // Never opened yet: installed, and nothing else known.
    let fresh = read("PCSX2", &at("Emu/Pcsx2"), &Places::default());
    assert_eq!((fresh.achievements, fresh.signed_in, fresh.hardcore), (None, None, None));

    // Newer RetroArch versions keep the token elsewhere, so it can't tell.
    put(&at("sd/Android/data/com.retroarch/files/retroarch.cfg"), "cheevos_username = \"SECRETNAME\"\n");
    let android = retroarch_on_android(&at("sd"), "com.retroarch").unwrap();
    assert_eq!((android.achievements, android.signed_in, android.hardcore), (no, None, yes));
    assert_eq!(android.systems, None);
    assert!(retroarch_on_android(&at("sd"), "com.retroarch.aarch64").is_none());
    assert_eq!(systems_with(["snes9x_libretro_android.so".into(), "azahar_libretro.so".into()]), ["snes"]);
}

/// Every file under a folder with its content.
fn files(root: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    let all = walkdir::WalkDir::new(root).sort_by_file_name().into_iter().flatten().filter(|e| e.file_type().is_file());
    all.map(|e| (e.path().to_path_buf(), fs::read(e.path()).unwrap())).collect()
}

#[cfg(windows)]
#[test]
fn looking_for_emulators_on_this_computer() {
    let pc = tempfile::tempdir().unwrap();
    put(&pc.path().join("RetroArch/retroarch.exe"), "");
    let found = companion_core::emulators::find(&[pc.path().join("RetroArch")], &[]);
    assert_eq!(found[0].folder, pc.path().join("RetroArch"));
}

/// Serves one release with one file, and gives the app what it needs to find it.
fn released(sha256: &str, body: &[u8]) -> (World, Arc<Mutex<Vec<String>>>) {
    let release = |base: &str| {
        serde_json::json!({"tag_name": "v0.2.0", "html_url": "https://example/notes", "assets": [
            {"name": "tassei-portable.exe", "size": body.len(), "digest": format!("sha256:{sha256}"), "browser_download_url": format!("{base}/files/app")}]})
        .to_string()
        .into_bytes()
    };
    let (files, log) = serve(HashMap::from([("/files/app".to_string(), body.to_vec())]));
    let (api, asked) = serve(HashMap::from([("/latest".to_string(), release(&files))]));
    let mut w = World::new();
    w.net.releases = format!("{api}/latest");
    w.net.downloads = format!("{files}/files/");
    w.log = log;
    (w, asked)
}

const ABC: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

#[test]
fn a_new_version_is_found_once_a_day_and_checked() {
    let (w, asked) = released(ABC, b"abc");
    let find = |current, fresh| updates::find(&w.net, &w.store, current, "tassei-portable.exe", fresh).unwrap();
    assert_eq!(find("0.2.0", false), None);
    let update = find("0.1.0", false).unwrap();
    assert_eq!((update.version.as_str(), update.size), ("0.2.0", 3));
    assert_eq!(asked.lock().unwrap().len(), 1);
    find("0.1.0", true);
    assert_eq!(asked.lock().unwrap().len(), 2);

    let to = w.dir.path().join("new/app");
    updates::download(&w.net, &update, &to, &job(&NO)).unwrap();
    assert_eq!(fs::read(&to).unwrap(), b"abc");
    // It is still there, so it isn't downloaded again.
    updates::download(&w.net, &update, &to, &job(&NO)).unwrap();
    assert_eq!(w.log.lock().unwrap().len(), 1);
}

#[test]
fn a_damaged_or_stopped_update_leaves_nothing() {
    for (body, stop, says) in [(&b"abd"[..], false, "damaged"), (b"abcd", false, "damaged"), (b"abc", true, "Stopped")] {
        let (w, _) = released(ABC, body);
        let update = updates::find(&w.net, &w.store, "0.1.0", "tassei-portable.exe", false).unwrap().unwrap();
        let to = w.dir.path().join("new/app");
        let e = updates::download(&w.net, &update, &to, &job(&AtomicBool::new(stop))).unwrap_err();
        assert!(e.to_string().contains(says), "{e}");
        assert_eq!(fs::read_dir(w.dir.path().join("new")).unwrap().count(), 0);
    }
}

#[test]
fn no_release_yet_is_not_a_problem() {
    let mut w = World::new();
    let (api, _) = serve(HashMap::new());
    w.net.releases = format!("{api}/latest");
    assert_eq!(updates::find(&w.net, &w.store, "0.1.0", "tassei-portable.exe", false).unwrap(), None);
}
