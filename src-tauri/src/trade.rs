//! Price check results from the official trade site's public API (search, then fetch the
//! cheapest listings). Called from here and not from the webview, which the trade site doesn't
//! allow (no CORS). Only on the user's request (clicking Search prices), never when the overlay
//! opens. There is no client-side rate limiter: each request is sent straight away and the trade
//! site's own HTTP 429 answer is reported with its Retry-After delay.
//!
//! Travel to a seller's hideout (opt-in, trade_session.rs): once turned on, with the user's login,
//! listings come with a ticket, and one click sends one ticket, as the trade site's button does.
//! Nothing else sends it: no timer, no retry, no queue, no second one while the first is answered.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde_json::{Value, json};
use tauri::AppHandle;
use tauri_plugin_http::reqwest;
use tauri_plugin_http::reqwest::header::{COOKIE, HeaderValue};

use crate::trade_session;

const API: &str = "https://www.pathofexile.com/api/trade2";
/// Listings fetched in one request (the API's maximum).
const FETCH_MAX: usize = 10;

/// How LazyPoe2 identifies itself to pathofexile.com (the data scripts: scripts/user-agent.mjs).
const USER_AGENT: &str = concat!(
    "LazyPoe2/",
    env!("CARGO_PKG_VERSION"),
    " (contact: https://github.com/chenluermax/LazyPoe2-zh)"
);

fn builder() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(15))
}

fn client() -> Result<reqwest::Client, String> {
    builder().build().map_err(|e| e.to_string())
}

/// For the requests that carry the login: HTTPS only, never followed to another address, sent once.
fn login_client() -> Result<reqwest::Client, String> {
    builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .build()
        .map_err(|e| e.to_string())
}

/// Seconds the trade site asks us to wait after an HTTP 429.
fn retry_after_secs(headers: &reqwest::header::HeaderMap) -> u64 {
    headers.get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse().ok()).unwrap_or(60)
}

/// Adds the login to a request to www.pathofexile.com, and refuses any other address.
fn with_login(request: reqwest::RequestBuilder, login: &str) -> Result<reqwest::RequestBuilder, String> {
    let to_the_site = request
        .try_clone()
        .and_then(|r| r.build().ok())
        .is_some_and(|r| r.url().scheme() == "https" && r.url().host_str() == Some("www.pathofexile.com") && r.url().port().is_none());
    if !to_the_site {
        return Err("the login is only for www.pathofexile.com".into());
    }
    let mut cookie = HeaderValue::from_str(&format!("POESESSID={login}")).map_err(|_| "the saved login can't be used".to_string())?;
    // Left out of what the HTTP library prints.
    cookie.set_sensitive(true);
    Ok(request.header(COOKIE, cookie))
}

fn read(status: reqwest::StatusCode, body: &[u8]) -> Result<Value, String> {
    let json: Value = serde_json::from_slice(body).map_err(|_| format!("the trade site answered {status}"))?;
    if !status.is_success() {
        let message = json["error"]["message"].as_str().unwrap_or("error");
        return Err(format!("the trade site answered {status}: {message}"));
    }
    Ok(json)
}

/// Sends one request immediately. Only the trade site's own HTTP 429 stops it, with the delay
/// the site asks for.
async fn ask(request: reqwest::RequestBuilder) -> Result<(reqwest::StatusCode, Vec<u8>), String> {
    let response = request.send().await.map_err(|e| e.to_string())?;
    let status = response.status();
    if status.as_u16() == 429 {
        let secs = retry_after_secs(response.headers());
        crate::log::line(format!("Trade site rate limit: retry after {secs} s."));
        return Err(format!("wait:{secs}"));
    }
    Ok((status, response.bytes().await.map_err(|e| e.to_string())?.to_vec()))
}

async fn send(request: reqwest::RequestBuilder) -> Result<Value, String> {
    let (status, body) = ask(request).await?;
    read(status, &body)
}

/// Searches, listings or offers: with the login when travel is on, so that they carry their ticket.
async fn send_for_listings(
    app: &AppHandle,
    request: impl Fn(reqwest::Client) -> reqwest::RequestBuilder,
) -> Result<Value, String> {
    let Some(login) = trade_session::usable(app) else {
        return send(request(client()?)).await;
    };
    let (status, body) = ask(with_login(request(login_client()?), &login)?).await?;
    if is_refusal(status) {
        trade_session::refused();
    }
    read(status, &body)
}

fn is_refusal(status: reqwest::StatusCode) -> bool {
    matches!(status.as_u16(), 401 | 403)
}

/// Searches the trade site: { id, total, result: [listing ids, cheapest first] }.
#[tauri::command]
pub async fn trade_search(league: String, query: Value) -> Result<Value, String> {
    let url = format!("{API}/search/poe2/{}", urlencode(&league));
    crate::debug::line(format!("[trade] search in {league}"));
    let result = send(client()?.post(url).header("Content-Type", "application/json").body(query.to_string())).await?;
    crate::debug::line(format!("[trade] {} results", result["total"]));
    Ok(result)
}

/// The sellers of a currency-like item on the trade site's exchange (cheapest first, up to 100,
/// with their offers): { total, result: { id: listing } }.
#[tauri::command]
pub async fn trade_exchange(app: AppHandle, league: String, query: Value) -> Result<Value, String> {
    let url = format!("{API}/exchange/poe2/{}", urlencode(&league));
    crate::debug::line(format!("[trade] exchange in {league}"));
    let request = |client: reqwest::Client| client.post(&url).header("Content-Type", "application/json").body(query.to_string());
    let result = send_for_listings(&app, request).await?;
    crate::debug::line(format!("[trade] {} exchange offers", result["total"]));
    Ok(result)
}

/// The listings (price, seller, item) of up to 10 ids of a search.
#[tauri::command]
pub async fn trade_fetch(app: AppHandle, search_id: String, ids: Vec<String>) -> Result<Value, String> {
    if ids.is_empty() || ids.len() > FETCH_MAX || !ids.iter().chain([&search_id]).all(|s| s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')) {
        return Err("bad listing ids".into());
    }
    let url = format!("{API}/fetch/{}?query={search_id}", ids.join(","));
    Ok(send_for_listings(&app, |client| client.get(&url)).await?["result"].take())
}

/// A travel request is waiting for its answer.
static TRAVELLING: AtomicBool = AtomicBool::new(false);

/// The one travel request allowed at a time, until dropped.
struct OneTravel<'a>(&'a AtomicBool);

impl<'a> OneTravel<'a> {
    fn begin(flag: &'a AtomicBool) -> Result<Self, String> {
        if flag.swap(true, Ordering::SeqCst) { Err(IN_PROGRESS.into()) } else { Ok(Self(flag)) }
    }
}

impl Drop for OneTravel<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

const IN_PROGRESS: &str = "A travel is already waiting for its answer: this click sent nothing.";
const NO_LOGIN: &str = "Travel to hideout is off, or no login is saved: see Options → Price check.";
const NO_TICKET: &str = "This offer has no travel ticket: open it on the trade site.";
const NO_ANSWER: &str = "No answer from the trade site. The travel may still have started: look at the game before you click again.";
const NOT_ACCEPTED: &str = "The trade site didn't accept this travel: the item may be sold. Nothing was sent again.";

/// The request the trade site's own button sends, with the listing's ticket.
fn travel_request(client: &reqwest::Client, login: &str, ticket: &str) -> Result<reqwest::RequestBuilder, String> {
    let request = client
        .post(format!("{API}/whisper"))
        .header("Content-Type", "application/json")
        .header("X-Requested-With", "XMLHttpRequest")
        .header("Origin", "https://www.pathofexile.com")
        .header("Referer", "https://www.pathofexile.com/trade2")
        .body(json!({ "token": ticket }).to_string());
    with_login(request, login)
}

/// What the site's answer means, in fixed texts: its own isn't shown.
fn travel_answer(status: reqwest::StatusCode, body: &[u8]) -> Result<(), String> {
    if is_refusal(status) {
        return Err(trade_session::REFUSED.into());
    }
    let accepted = status.is_success() && serde_json::from_slice::<Value>(body).is_ok_and(|answer| answer["success"].as_bool() != Some(false) && answer["error"].is_null());
    if accepted { Ok(()) } else { Err(NOT_ACCEPTED.into()) }
}

/// Travel to the seller's hideout: one click of the user, one request.
#[tauri::command]
pub async fn trade_travel(app: AppHandle, token: String) -> Result<(), String> {
    let _one = OneTravel::begin(&TRAVELLING)?;
    if trade_session::is_refused() {
        return Err(trade_session::REFUSED.into());
    }
    let login = trade_session::usable(&app).ok_or(NO_LOGIN)?;
    if token.is_empty() {
        return Err(NO_TICKET.into());
    }
    match ask(travel_request(&login_client()?, &login, &token)?).await {
        Ok((status, body)) => {
            crate::debug::line(format!("[trade] travel to hideout: the site answered {}", status.as_u16()));
            if is_refusal(status) {
                trade_session::refused();
            }
            travel_answer(status, &body)
        }
        Err(e) if e.starts_with("wait:") => Err(e),
        Err(_) => {
            crate::debug::line("[trade] travel to hideout: no answer");
            Err(NO_ANSWER.into())
        }
    }
}

fn urlencode(text: &str) -> String {
    let mut out = String::new();
    for b in text.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_trade_site_retry_after() {
        let mut headers = reqwest::header::HeaderMap::new();
        assert_eq!(retry_after_secs(&headers), 60);
        headers.insert("retry-after", "17".parse().unwrap());
        assert_eq!(retry_after_secs(&headers), 17);
        headers.insert("retry-after", " 9 ".parse().unwrap());
        assert_eq!(retry_after_secs(&headers), 9);
    }

    const LOGIN: &str = "0123456789abcdef0123456789abcdef";

    /// A site on this PC that gives the same answer to each connection, and how many it got.
    fn fake_site(answer: &'static str) -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let count = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let seen = count.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { return };
                seen.fetch_add(1, Ordering::SeqCst);
                let _ = stream.read(&mut [0; 4096]);
                let _ = stream.write_all(answer.as_bytes());
            }
        });
        (url, count)
    }

    #[test]
    fn one_travel_is_one_request_whatever_the_answer() {
        const END: &str = "Connection: close\r\nContent-Length: 0\r\n\r\n";
        let answers: [(&'static str, Option<u16>); 6] = [
            (concat!("HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 16\r\n\r\n", r#"{"success":true}"#), Some(200)),
            ("HTTP/1.1 401 Unauthorized\r\n", Some(401)),
            ("HTTP/1.1 403 Forbidden\r\n", Some(403)),
            ("HTTP/1.1 302 Found\r\nLocation: /elsewhere\r\n", Some(302)),
            ("HTTP/1.1 500 Internal Server Error\r\n", Some(500)),
            // Cut without an answer.
            ("", None),
        ];
        // As login_client, but this fake site has no HTTPS.
        let client = builder().redirect(reqwest::redirect::Policy::none()).retry(reqwest::retry::never()).build().unwrap();
        let ask_once = |answer: &'static str| {
            let (url, count) = fake_site(answer);
            let got = tauri::async_runtime::block_on(ask(client.post(&url).body("{}")));
            std::thread::sleep(Duration::from_millis(50));
            assert_eq!(count.load(Ordering::SeqCst), 1, "{answer}");
            (url, count, got)
        };
        for (answer, status) in answers {
            let whole = if answer.is_empty() || answer.contains("200 OK") { answer } else { Box::leak(format!("{answer}{END}").into_boxed_str()) };
            assert_eq!(ask_once(whole).2.ok().map(|(s, _)| s.as_u16()), status, "{answer}");
        }
        // 429: report the site's delay; the desktop client has no hidden request queue.
        let (url, count, got) = ask_once(Box::leak(format!("HTTP/1.1 429 Too Many Requests\r\nRetry-After: 77\r\n{END}").into_boxed_str()));
        assert_eq!(got.unwrap_err(), "wait:77");
        let again = tauri::async_runtime::block_on(ask(client.post(&url).body("{}")));
        assert_eq!(again.unwrap_err(), "wait:77");
        assert_eq!(count.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn a_second_travel_is_refused_while_the_first_waits() {
        let flag = AtomicBool::new(false);
        let first = OneTravel::begin(&flag).unwrap();
        assert_eq!(OneTravel::begin(&flag).err().unwrap(), IN_PROGRESS);
        // The refused one doesn't free the place of the first.
        assert!(OneTravel::begin(&flag).is_err());
        drop(first);
        assert!(OneTravel::begin(&flag).is_ok());
    }

    #[test]
    fn answers_are_told_in_fixed_words() {
        let answer = |status: u16, body: &str| travel_answer(reqwest::StatusCode::from_u16(status).unwrap(), body.as_bytes());
        assert_eq!(answer(200, r#"{"success":true}"#), Ok(()));
        for status in [401, 403] {
            assert_eq!(answer(status, LOGIN), Err(trade_session::REFUSED.into()));
        }
        for (status, body) in [(200, r#"{"success":false}"#), (200, r#"{"error":{"message":"x"}}"#), (200, "<html>"), (302, ""), (400, LOGIN), (404, "{}"), (500, "")] {
            assert_eq!(answer(status, body), Err(NOT_ACCEPTED.into()), "{status} {body}");
        }
    }

    #[test]
    fn the_login_only_goes_to_the_site_over_https() {
        let client = login_client().unwrap();
        for url in [
            "http://www.pathofexile.com/api/trade2/whisper", "https://pathofexile.com/", "https://api.pathofexile.com/", "https://www.pathofexile.com.example.org/",
            "https://www.pathofexile.com:8443/", "https://github.com/chenluermax/LazyPoe2-zh", "https://poe.ninja/",
        ] {
            let error = with_login(client.get(url), LOGIN).expect_err(url);
            assert!(!error.contains(LOGIN));
        }
        let request = travel_request(&client, LOGIN, "ticket").unwrap().build().unwrap();
        assert_eq!(request.url().as_str(), "https://www.pathofexile.com/api/trade2/whisper");
        assert_eq!(request.headers()[COOKIE].to_str().unwrap(), format!("POESESSID={LOGIN}"));
        assert_eq!(request.body().unwrap().as_bytes().unwrap(), br#"{"token":"ticket"}"#);
        // Not in what the HTTP library prints of a request.
        assert!(!format!("{request:?}").contains(LOGIN));
        // The client's own name (`identifies_itself`): nothing here takes its place.
        assert!(!request.headers().contains_key("user-agent"));
        assert!(format!("{client:?}").contains(USER_AGENT));
    }

    /// Read from a local server standing for the site: nothing is sent to pathofexile.com.
    #[test]
    fn identifies_itself() {
        use std::io::{Read, Write};
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", server.local_addr().unwrap());
        let received = std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let mut request = Vec::new();
            let mut chunk = [0; 1024];
            while !request.windows(4).any(|w| w == b"\r\n\r\n") {
                let read = stream.read(&mut chunk).unwrap();
                assert!(read > 0, "the request was cut");
                request.extend_from_slice(&chunk[..read]);
            }
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
            String::from_utf8(request).unwrap()
        });
        tauri::async_runtime::block_on(async { client().unwrap().get(url).send().await }).unwrap();
        let request = received.join().unwrap();
        let agents: Vec<_> = request.lines().filter_map(|l| l.split_once(": ").filter(|(name, _)| name.eq_ignore_ascii_case("user-agent"))).map(|(_, value)| value).collect();
        let version = env!("CARGO_PKG_VERSION");
        assert_eq!(agents, [format!("LazyPoe2/{version} (contact: https://github.com/chenluermax/LazyPoe2-zh)")]);
        // No registration with GGG to claim, no browser to pretend to be.
        assert!(!agents[0].contains("OAuth") && !agents[0].contains("Mozilla"));
    }

    #[test]
    fn encodes_the_league() {
        assert_eq!(urlencode("Conquerors of Wraeclast"), "Conquerors%20of%20Wraeclast");
    }
}
