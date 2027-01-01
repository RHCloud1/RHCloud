//! Videos for the player inside the interface. The webview asks this app for them instead of the
//! network: `convertFileSrc(name, 'rhvideo')` in the frontend, piece by piece through [`entry`].

use super::entry;
use tauri::http::{Request, Response, StatusCode, header};

pub const SCHEME: &str = "rhvideo";

/// An answer may be shorter than what was asked for; the player then asks for the rest.
const PART_BYTES: u64 = 1024 * 1024;

pub async fn respond(request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let range = request.headers().get(header::RANGE).and_then(|range| range.to_str().ok());
    let found = match (video_path(request.uri().path()), part_range(range)) {
        (Some(path), Some(range)) => entry::file_part(&path, &range).await,
        _ => None,
    };
    let response = match found {
        Some(part) => Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, "video/mp4")
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_LENGTH, part.bytes.len())
            .header(header::CONTENT_RANGE, part.content_range)
            .body(part.bytes),
        None => Response::builder().status(StatusCode::BAD_GATEWAY).body(Vec::new()),
    };
    response.unwrap_or_default()
}

/// Only plain names, so that nothing else of the server can be asked for.
fn video_path(path: &str) -> Option<String> {
    let name = path.strip_prefix('/')?;
    let plain = !name.is_empty() && name.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-');
    plain.then(|| format!("/app/{name}"))
}

/// The player asks for everything from some point on, which would be the whole file at once.
fn part_range(range: Option<&str>) -> Option<String> {
    let (start, end) = match range {
        Some(range) => range.strip_prefix("bytes=")?.split_once('-')?,
        None => ("0", ""),
    };
    let start = start.parse::<u64>().ok()?;
    let last = start.checked_add(PART_BYTES - 1)?;
    let end = end.parse::<u64>().map_or(last, |end| end.min(last));
    (start <= end).then(|| format!("bytes={start}-{end}"))
}

#[cfg(test)]
mod tests {
    use super::{part_range, video_path};

    #[test]
    fn parts_are_limited() {
        assert_eq!(part_range(None).as_deref(), Some("bytes=0-1048575"));
        assert_eq!(part_range(Some("bytes=5-")).as_deref(), Some("bytes=5-1048580"));
        assert_eq!(part_range(Some("bytes=5-9")).as_deref(), Some("bytes=5-9"));
        assert_eq!(part_range(Some("bytes=-500")), None);
        assert_eq!(part_range(Some("bytes=9-5")), None);
    }

    #[test]
    fn only_plain_names_are_videos() {
        assert_eq!(video_path("/guide-usdt").as_deref(), Some("/app/guide-usdt"));
        assert_eq!(video_path("/../s/x"), None);
        assert_eq!(video_path("/a%2Fb"), None);
        assert_eq!(video_path("/"), None);
    }
}
