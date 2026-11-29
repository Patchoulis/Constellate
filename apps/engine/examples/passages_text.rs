//! The passages read from the PDFs given as arguments, one per line, to compare two versions of the reader on
//! one's own machine:
//!
//! ```text
//! cargo run --release --example passages_text -- path/to/a.pdf path/to/b.pdf ... > passages.txt
//! ```
//!
//! Each line is `file<TAB>page<TAB>kind<TAB>text`, the passage's line breaks written as ` / `. Then, on standard
//! error, for each paper: how many big operators (sums, products, unions, intersections, integrals) its passages
//! have, and how many of them have their limits written with them (`∑_{…}` or `∑^{…}`).

use constellate::text::pdf::passages::read_passages;
use constellate::text::pdf::read_in_this_process;

const BIG_OPERATORS: [char; 18] =
    ['∑', '∏', '∐', '⋃', '⋂', '⋀', '⋁', '⨁', '⨂', '⨀', '⨄', '⨆', '⨅', '∫', '∬', '∭', '∮', '∯'];

fn main() {
    for path in std::env::args().skip(1) {
        let name = std::path::Path::new(&path).file_name().map_or(path.clone(), |name| name.to_string_lossy().into());
        let bytes = match std::fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) => {
                eprintln!("{name}: not read ({error})");
                continue;
            }
        };
        let reading = match read_in_this_process(&bytes) {
            Ok(reading) => reading,
            Err(error) => {
                eprintln!("{name}: not read ({error:?})");
                continue;
            }
        };
        let passages = read_passages(&reading.pages);
        let (mut operators, mut with_limits) = (0usize, 0usize);
        for passage in &passages.passages {
            let chars: Vec<char> = passage.text.chars().collect();
            for (at, c) in chars.iter().enumerate() {
                if BIG_OPERATORS.contains(c) {
                    operators += 1;
                    if matches!(chars.get(at + 1..at + 3), Some(['_' | '^', '{'])) {
                        with_limits += 1;
                    }
                }
            }
            println!("{name}\t{}\t{:?}\t{}", passage.address.page, passage.kind, passage.text.replace('\n', " / "));
        }
        eprintln!("{name}: {operators} big operators, {with_limits} with their limits written with them");
    }
}
