fn main() {
    std::process::exit(akbun_storyboard::cli(std::env::args().skip(1).collect()));
}
