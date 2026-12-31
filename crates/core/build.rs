fn main() {
    let root = "vendor/rcheevos";
    let sources = [
        "rc_compat.c",
        "rhash/aes.c",
        "rhash/cdreader.c",
        "rhash/hash.c",
        "rhash/hash_disc.c",
        "rhash/hash_encrypted.c",
        "rhash/hash_rom.c",
        "rhash/hash_zip.c",
        "rhash/md5.c",
    ];
    cc::Build::new()
        .include(format!("{root}/include"))
        .define("RC_STATIC", None)
        .files(sources.iter().map(|f| format!("{root}/src/{f}")))
        .warnings(false)
        .compile("rhash");
    println!("cargo:rerun-if-changed={root}");
}
