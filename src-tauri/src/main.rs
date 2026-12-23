#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use serde_json::Value;

const FIRST_GEN_MAX_ID: u32 = 151;

#[derive(Debug, Serialize)]
struct PokemonSummary {
    id: u32,
    name: String,
    image: String,
}

#[derive(Debug, Serialize)]
struct PokemonStat {
    name: String,
    value: u32,
}

#[derive(Debug, Serialize)]
struct PokemonDetail {
    id: u32,
    name: String,
    image: String,
    types: Vec<String>,
    height: u32,
    weight: u32,
    abilities: Vec<String>,
    stats: Vec<PokemonStat>,
    description: String,
}

async fn get_json(path: &str) -> Result<Value, String> {
    let url = format!("https://pokeapi.co/api/v2/{path}");
    reqwest::Client::new()
        .get(url)
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con PokéAPI: {e}"))?
        .error_for_status()
        .map_err(|e| format!("PokéAPI respondió con un error: {e}"))?
        .json::<Value>()
        .await
        .map_err(|e| format!("No se pudo leer la respuesta de PokéAPI: {e}"))
}

fn pokemon_id_from_url(url: &str) -> Option<u32> {
    url.trim_end_matches('/')
        .rsplit('/')
        .next()?
        .parse::<u32>()
        .ok()
}

fn black_white_sprite_url(id: u32, animated: bool) -> String {
    if animated {
        format!("https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/{id}.gif")
    } else {
        format!("https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/{id}.png")
    }
}

#[tauri::command]
async fn list_pokemon(offset: u32, limit: u32) -> Result<Vec<PokemonSummary>, String> {
    if offset >= FIRST_GEN_MAX_ID {
        return Ok(Vec::new());
    }
    let limit = limit.clamp(1, 48).min(FIRST_GEN_MAX_ID - offset);
    let page = get_json(&format!("pokemon?offset={offset}&limit={limit}")).await?;
    let results = page["results"]
        .as_array()
        .ok_or_else(|| "PokéAPI devolvió una lista inesperada.".to_string())?;

    Ok(results
        .iter()
        .filter_map(|item| {
            let id = pokemon_id_from_url(item["url"].as_str()?)?;
            if id == 0 || id > FIRST_GEN_MAX_ID {
                return None;
            }
            Some(PokemonSummary {
                id,
                name: item["name"].as_str()?.to_string(),
                image: black_white_sprite_url(id, true),
            })
        })
        .collect())
}

#[tauri::command]
async fn get_pokemon_detail(identifier: String) -> Result<PokemonDetail, String> {
    let identifier = identifier.trim().to_lowercase();
    if identifier.is_empty()
        || !identifier
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err("Escribe un nombre o número de Pokémon válido.".to_string());
    }

    let pokemon = get_json(&format!("pokemon/{identifier}")).await?;
    let id = pokemon["id"]
        .as_u64()
        .ok_or_else(|| "PokéAPI devolvió un Pokémon sin número.".to_string())? as u32;
    if id == 0 || id > FIRST_GEN_MAX_ID {
        return Err(
            "Esta Pokédex incluye solo la primera generación: Kanto, #001–#151.".to_string(),
        );
    }
    let name = pokemon["name"].as_str().unwrap_or("unknown").to_string();
    let black_white = &pokemon["sprites"]["versions"]["generation-v"]["black-white"];
    let image = black_white["animated"]["front_default"]
        .as_str()
        .or_else(|| black_white["front_default"].as_str())
        .map(str::to_string)
        .unwrap_or_else(|| black_white_sprite_url(id, false));

    let types = pokemon["types"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| entry["type"]["name"].as_str().map(str::to_string))
        .collect();
    let abilities = pokemon["abilities"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| entry["ability"]["name"].as_str().map(str::to_string))
        .collect();
    let stats = pokemon["stats"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            Some(PokemonStat {
                name: entry["stat"]["name"].as_str()?.to_string(),
                value: entry["base_stat"].as_u64()? as u32,
            })
        })
        .collect();

    let species = get_json(&format!("pokemon-species/{id}")).await.ok();
    let description = species
        .as_ref()
        .and_then(spanish_description)
        .unwrap_or_else(|| "No hay una descripción disponible para este Pokémon.".to_string());

    Ok(PokemonDetail {
        id,
        name,
        image,
        types,
        height: pokemon["height"].as_u64().unwrap_or(0) as u32,
        weight: pokemon["weight"].as_u64().unwrap_or(0) as u32,
        abilities,
        stats,
        description,
    })
}

fn spanish_description(species: &Value) -> Option<String> {
    let entries = species["flavor_text_entries"].as_array()?;
    let entry = entries
        .iter()
        .find(|item| item["language"]["name"].as_str() == Some("es"))
        .or_else(|| {
            entries
                .iter()
                .find(|item| item["language"]["name"].as_str() == Some("en"))
        })?;
    let text = entry["flavor_text"]
        .as_str()?
        .replace(['\n', '\u{000c}'], " ");
    Some(text.split_whitespace().collect::<Vec<_>>().join(" "))
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![list_pokemon, get_pokemon_detail])
        .run(tauri::generate_context!())
        .expect("error while running Pokédex");
}
