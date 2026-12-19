//! Price check results from the official trade site's public API (search, then fetch the
//! cheapest listings). Called from here and not from the webview, which the trade site doesn't
//! allow (no CORS). Only on the user's request (opening the price check, or its Search button),
//! two requests a check. There is no client-side rate limiter: each request is sent straight away
//! and the trade site's own HTTP 429 answer is reported with its Retry-After delay.
//!
//! With the user's trade-site login (opt-in, trade_session.rs), listings come with their
//! "Travel to Hideout" ticket, and one click sends it, as the trade site's button does.

use std::time::Duration;

use serde_json::{Value, json};
use tauri::AppHandle;
use tauri_plugin_http::reqwest;

const API: &str = "https://www.pathofexile.com/api/trade2";
/// Listings fetched in one request (the API's maximum).
const FETCH_MAX: usize = 10;

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(concat!("LazyPoe2/", env!("CARGO_PKG_VERSION"), " (github.com/chenluermax/LazyPoe2-zh)"))
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

/// Seconds the trade site asks us to wait after an HTTP 429.
fn retry_after_secs(headers: &reqwest::header::HeaderMap) -> u64 {
    headers.get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse().ok()).unwrap_or(60)
}

/// Sends one request immediately. Only the trade site's own HTTP 429 stops it, with the delay
/// the site asks for.
async fn send(request: reqwest::RequestBuilder) -> Result<Value, String> {
    let response = request.send().await.map_err(|e| e.to_string())?;
    let status = response.status();
    if status.as_u16() == 429 {
        let secs = retry_after_secs(response.headers());
        crate::log::line(format!("Trade site rate limit: retry after {secs} s."));
        return Err(format!("wait:{secs}"));
    }
    let body = response.bytes().await.map_err(|e| e.to_string())?;
    let json: Value = serde_json::from_slice(&body).map_err(|_| format!("the trade site answered {status}"))?;
    if !status.is_success() {
        let message = json["error"]["message"].as_str().unwrap_or("error");
        return Err(format!("the trade site answered {status}: {message}"));
    }
    Ok(json)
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
/// with their offers): { total, result: { id: listing } }. With the user's login, the Instant
/// Buyout ones may carry a hideout ticket.
#[tauri::command]
pub async fn trade_exchange(app: AppHandle, league: String, query: Value) -> Result<Value, String> {
    let url = format!("{API}/exchange/poe2/{}", urlencode(&league));
    crate::debug::line(format!("[trade] exchange in {league}"));
    let request = client()?.post(url).header("Content-Type", "application/json").body(query.to_string());
    let result = send(with_login(&app, request)).await?;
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
    Ok(send(with_login(&app, client()?.get(url))).await?["result"].take())
}

/// Adds the user's login, if they gave one: the listings then carry their hideout ticket.
fn with_login(app: &AppHandle, request: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
    match crate::trade_session::get(app) {
        Some(id) => request.header("Cookie", format!("POESESSID={id}")),
        None => request,
    }
}

/// Travel to the seller's hideout: what the trade site's button sends, with the listing's ticket.
#[tauri::command]
pub async fn trade_travel(app: AppHandle, token: String) -> Result<(), String> {
    if crate::trade_session::get(&app).is_none() {
        return Err("No trade-site login: add it in Options → Price check.".into());
    }
    crate::debug::line("[trade] travel to hideout requested");
    let request = client()?
        .post(format!("{API}/whisper"))
        .header("Content-Type", "application/json")
        .header("X-Requested-With", "XMLHttpRequest")
        .header("Origin", "https://www.pathofexile.com")
        .header("Referer", "https://www.pathofexile.com/trade2")
        .body(json!({ "token": token }).to_string());
    let answer = send(with_login(&app, request)).await.map_err(|e| {
        crate::debug::line(format!("[trade] travel failed: {e}"));
        e
    })?;
    if answer["success"].as_bool() == Some(false) {
        return Err("the trade site refused (logged out, or the item is gone?)".into());
    }
    Ok(())
}

/// The account name of the login ("Name#1234"), to hide the user's own listings. None if the
/// site doesn't say (the user can type it in the options).
pub async fn account_name(app: &AppHandle) -> Option<String> {
    let request = with_login(app, client().ok()?.get("https://www.pathofexile.com/character-window/get-account-name"));
    let answer: Value = serde_json::from_slice(&request.send().await.ok()?.bytes().await.ok()?).ok()?;
    let name = answer["accountName"].as_str()?.to_string();
    crate::debug::line("[trade] login checked: account found");
    Some(name)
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

    #[test]
    fn encodes_the_league() {
        assert_eq!(urlencode("Conquerors of Wraeclast"), "Conquerors%20of%20Wraeclast");
    }
}
