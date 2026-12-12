//! Just enough of Minecraft's NBT format to read and write servers.dat, which Minecraft keeps
//! uncompressed. Every tag a file has is kept, in its order, so a file written back holds
//! everything it was read with. Strings stay as the file's own bytes (Java's modified UTF-8),
//! so copying one from file to file never changes it.

use std::io::{self, Read};

#[derive(Debug, Clone, PartialEq)]
pub enum Tag {
    Byte(i8),
    Short(i16),
    Int(i32),
    Long(i64),
    Float(f32),
    Double(f64),
    ByteArray(Vec<i8>),
    String(Vec<u8>),
    /// The type of the list's tags, and the tags.
    List(u8, Vec<Tag>),
    Compound(Vec<(Vec<u8>, Tag)>),
    IntArray(Vec<i32>),
    LongArray(Vec<i64>),
}

const COMPOUND: u8 = 10;

impl Tag {
    #[cfg(test)]
    pub fn string(text: &str) -> Tag {
        Tag::String(text.as_bytes().to_vec())
    }

    /// The text of a string tag. Modified UTF-8 matches UTF-8 for everything an address or a
    /// name usually holds.
    pub fn as_str(&self) -> Option<String> {
        match self {
            Tag::String(bytes) => Some(String::from_utf8_lossy(bytes).into_owned()),
            _ => None,
        }
    }

    pub fn get(&self, key: &str) -> Option<&Tag> {
        match self {
            Tag::Compound(entries) => entries.iter().find(|(name, _)| name == key.as_bytes()).map(|(_, tag)| tag),
            _ => None,
        }
    }

    pub fn get_mut(&mut self, key: &str) -> Option<&mut Tag> {
        match self {
            Tag::Compound(entries) => entries.iter_mut().find(|(name, _)| name == key.as_bytes()).map(|(_, tag)| tag),
            _ => None,
        }
    }

    pub fn insert(&mut self, key: &str, value: Tag) {
        if let Some(old) = self.get_mut(key) {
            *old = value;
        } else if let Tag::Compound(entries) = self {
            entries.push((key.as_bytes().to_vec(), value));
        }
    }

    fn id(&self) -> u8 {
        match self {
            Tag::Byte(_) => 1,
            Tag::Short(_) => 2,
            Tag::Int(_) => 3,
            Tag::Long(_) => 4,
            Tag::Float(_) => 5,
            Tag::Double(_) => 6,
            Tag::ByteArray(_) => 7,
            Tag::String(_) => 8,
            Tag::List(..) => 9,
            Tag::Compound(_) => COMPOUND,
            Tag::IntArray(_) => 11,
            Tag::LongArray(_) => 12,
        }
    }
}

/// A file's root compound (its name, always empty in servers.dat, is dropped).
pub fn read(bytes: &[u8]) -> io::Result<Tag> {
    let mut input = bytes;
    if read_u8(&mut input)? != COMPOUND {
        return Err(bad("the file doesn't start with a compound"));
    }
    read_string(&mut input)?;
    read_payload(&mut input, COMPOUND, 0)
}

/// `root` as a file, with an empty root name, the way Minecraft writes servers.dat.
pub fn write(root: &Tag) -> Vec<u8> {
    let mut out = vec![root.id(), 0, 0];
    write_payload(&mut out, root);
    out
}

fn bad(what: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, format!("not an NBT file: {what}"))
}

fn take<const N: usize>(input: &mut &[u8]) -> io::Result<[u8; N]> {
    let mut bytes = [0; N];
    input.read_exact(&mut bytes)?;
    Ok(bytes)
}

fn read_u8(input: &mut &[u8]) -> io::Result<u8> {
    Ok(take::<1>(input)?[0])
}

fn read_len(input: &mut &[u8]) -> io::Result<usize> {
    let len = i32::from_be_bytes(take(input)?);
    // Every entry takes at least a byte, so a length past the end of the file is a broken file.
    usize::try_from(len).ok().filter(|&len| len <= input.len()).ok_or_else(|| bad("a length runs past the end"))
}

fn read_string(input: &mut &[u8]) -> io::Result<Vec<u8>> {
    let len = u16::from_be_bytes(take(input)?) as usize;
    if len > input.len() {
        return Err(bad("a string runs past the end"));
    }
    let (text, rest) = input.split_at(len);
    *input = rest;
    Ok(text.to_vec())
}

fn read_payload(input: &mut &[u8], id: u8, depth: usize) -> io::Result<Tag> {
    if depth > 512 {
        return Err(bad("nested too deep"));
    }
    Ok(match id {
        1 => Tag::Byte(i8::from_be_bytes(take(input)?)),
        2 => Tag::Short(i16::from_be_bytes(take(input)?)),
        3 => Tag::Int(i32::from_be_bytes(take(input)?)),
        4 => Tag::Long(i64::from_be_bytes(take(input)?)),
        5 => Tag::Float(f32::from_be_bytes(take(input)?)),
        6 => Tag::Double(f64::from_be_bytes(take(input)?)),
        7 => Tag::ByteArray((0..read_len(input)?).map(|_| Ok(i8::from_be_bytes(take(input)?))).collect::<io::Result<_>>()?),
        8 => Tag::String(read_string(input)?),
        9 => {
            let kind = read_u8(input)?;
            let len = read_len(input)?;
            Tag::List(kind, (0..len).map(|_| read_payload(input, kind, depth + 1)).collect::<io::Result<_>>()?)
        }
        COMPOUND => {
            let mut entries = Vec::new();
            loop {
                let kind = read_u8(input)?;
                if kind == 0 {
                    break Tag::Compound(entries);
                }
                let name = read_string(input)?;
                entries.push((name, read_payload(input, kind, depth + 1)?));
            }
        }
        11 => Tag::IntArray((0..read_len(input)?).map(|_| Ok(i32::from_be_bytes(take(input)?))).collect::<io::Result<_>>()?),
        12 => Tag::LongArray((0..read_len(input)?).map(|_| Ok(i64::from_be_bytes(take(input)?))).collect::<io::Result<_>>()?),
        _ => return Err(bad("unknown tag type")),
    })
}

fn write_string(out: &mut Vec<u8>, text: &[u8]) {
    out.extend_from_slice(&(text.len().min(u16::MAX as usize) as u16).to_be_bytes());
    out.extend_from_slice(&text[..text.len().min(u16::MAX as usize)]);
}

fn write_payload(out: &mut Vec<u8>, tag: &Tag) {
    match tag {
        Tag::Byte(value) => out.extend_from_slice(&value.to_be_bytes()),
        Tag::Short(value) => out.extend_from_slice(&value.to_be_bytes()),
        Tag::Int(value) => out.extend_from_slice(&value.to_be_bytes()),
        Tag::Long(value) => out.extend_from_slice(&value.to_be_bytes()),
        Tag::Float(value) => out.extend_from_slice(&value.to_be_bytes()),
        Tag::Double(value) => out.extend_from_slice(&value.to_be_bytes()),
        Tag::ByteArray(values) => {
            out.extend_from_slice(&(values.len() as i32).to_be_bytes());
            out.extend(values.iter().map(|value| *value as u8));
        }
        Tag::String(text) => write_string(out, text),
        Tag::List(kind, tags) => {
            out.push(if tags.is_empty() { *kind } else { tags[0].id() });
            out.extend_from_slice(&(tags.len() as i32).to_be_bytes());
            for tag in tags {
                write_payload(out, tag);
            }
        }
        Tag::Compound(entries) => {
            for (name, tag) in entries {
                out.push(tag.id());
                write_string(out, name);
                write_payload(out, tag);
            }
            out.push(0);
        }
        Tag::IntArray(values) => {
            out.extend_from_slice(&(values.len() as i32).to_be_bytes());
            for value in values {
                out.extend_from_slice(&value.to_be_bytes());
            }
        }
        Tag::LongArray(values) => {
            out.extend_from_slice(&(values.len() as i32).to_be_bytes());
            for value in values {
                out.extend_from_slice(&value.to_be_bytes());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_back_what_it_read() {
        let root = Tag::Compound(vec![
            (b"servers".to_vec(), Tag::List(COMPOUND, vec![Tag::Compound(vec![(b"ip".to_vec(), Tag::string("play.cubecraft.net")), (b"hidden".to_vec(), Tag::Byte(0))])])),
            (b"numbers".to_vec(), Tag::IntArray(vec![1, -2, 3])),
            (b"empty".to_vec(), Tag::List(0, Vec::new())),
            (b"long".to_vec(), Tag::LongArray(vec![i64::MIN])),
            (b"d".to_vec(), Tag::Double(1.5)),
        ]);
        let bytes = write(&root);
        assert_eq!(read(&bytes).unwrap(), root);
        assert_eq!(write(&read(&bytes).unwrap()), bytes);
    }

    #[test]
    fn a_broken_file_is_an_error() {
        assert!(read(b"").is_err());
        assert!(read(&[10, 0, 0, 9, 0, 1, b's', 10, 0x7f, 0xff, 0xff, 0xff]).is_err());
        assert!(read(b"hello world").is_err());
    }
}
