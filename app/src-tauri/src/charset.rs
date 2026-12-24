use encoding_rs::GB18030;
use serde::{Deserialize, Serialize};
use std::io;
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub enum Charset {
    #[default]
    #[serde(rename = "UTF-8")]
    Utf8,
    #[serde(rename = "UTF-16 LE")]
    Le,
    #[serde(rename = "UTF-16 BE")]
    Be,
    #[serde(rename = "GB18030")]
    Gb,
}
fn invalid() -> io::Error {
    io::Error::other(
        "无法无损识别此文件的文本编码，可能是二进制文件。请先将副本转换为 UTF-8；原文件未修改。",
    )
}
impl Charset {
    pub fn encode(self, s: &str) -> io::Result<Vec<u8>> {
        Ok(match self {
            Self::Utf8 => s.as_bytes().to_vec(),
            Self::Le | Self::Be => s
                .encode_utf16()
                .flat_map(|u| {
                    if self == Self::Le {
                        u.to_le_bytes()
                    } else {
                        u.to_be_bytes()
                    }
                })
                .collect(),
            Self::Gb => {
                let (b, _, errors) = GB18030.encode(s);
                if errors {
                    return Err(invalid());
                }
                b.into_owned()
            }
        })
    }
    pub fn detect(bytes: &[u8]) -> io::Result<(Self, String)> {
        let (c, s) = if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
            let le = bytes[0] == 0xff;
            if bytes.len() % 2 != 0 {
                return Err(invalid());
            }
            let u: Vec<_> = bytes
                .chunks_exact(2)
                .map(|a| {
                    if le {
                        u16::from_le_bytes([a[0], a[1]])
                    } else {
                        u16::from_be_bytes([a[0], a[1]])
                    }
                })
                .collect();
            (
                if le { Self::Le } else { Self::Be },
                String::from_utf16(&u).map_err(|_| invalid())?,
            )
        } else if let Ok(s) = std::str::from_utf8(bytes) {
            (Self::Utf8, s.to_owned())
        } else {
            if bytes.starts_with(&[0xef, 0xbb, 0xbf]) {
                return Err(invalid());
            }
            let s = GB18030
                .decode_without_bom_handling_and_without_replacement(bytes)
                .ok_or_else(invalid)?;
            if Self::Gb.encode(&s)? != bytes {
                return Err(invalid());
            }
            (Self::Gb, s.into_owned())
        };
        if s.chars()
            .any(|c| c.is_ascii_control() && !matches!(c, '\t' | '\r' | '\n' | '\x0c'))
        {
            return Err(invalid());
        }
        Ok((c, s))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn detects_without_altering_bytes() {
        for (enc, text) in [
            (Charset::Utf8, "\u{feff}笔记\r\n"),
            (Charset::Le, "\u{feff}甲😀"),
            (Charset::Be, "\u{feff}乙\r"),
            (Charset::Gb, "旧文档\r\n第二行"),
        ] {
            let b = enc.encode(text).unwrap();
            let (got, s) = Charset::detect(&b).unwrap();
            assert_eq!((got, s.as_str()), (enc, text));
            assert_eq!(got.encode(&s).unwrap(), b);
        }
    }
    #[test]
    fn rejects_binary_and_broken_input() {
        for b in [
            &b"PK\x03\x04"[..],
            &[0xff],
            &[0xff, 0xfe, 0],
            &[0xfe, 0xff, 0xd8, 0x00],
        ] {
            assert!(Charset::detect(b).is_err());
        }
    }
}
