import { invoke as tauriInvoke } from '@tauri-apps/api/core';

const PAGE_SIZE = 24;
const FIRST_GEN_MAX_ID = 151;
const WEB_DEMO = import.meta.env.VITE_WEB_DEMO === 'true';
const TYPE_LABELS = { normal: 'Normal', fire: 'Fuego', water: 'Agua', electric: 'Eléctrico', grass: 'Planta', ice: 'Hielo', fighting: 'Lucha', poison: 'Veneno', ground: 'Tierra', flying: 'Volador', psychic: 'Psíquico', bug: 'Bicho', rock: 'Roca', ghost: 'Fantasma', dragon: 'Dragón', dark: 'Siniestro', steel: 'Acero', fairy: 'Hada' };
const STAT_LABELS = { hp: 'PS', attack: 'Ataque', defense: 'Defensa', 'special-attack': 'At. Esp.', 'special-defense': 'Def. Esp.', speed: 'Velocidad' };
const TYPE_TONES = { normal: '#a6a6a0', fire: '#f29a59', water: '#68a4e9', electric: '#e9bf4f', grass: '#69b88a', ice: '#78c8c5', fighting: '#dd7774', poison: '#ad82ca', ground: '#c9a567', flying: '#899dde', psychic: '#e57c9c', bug: '#98ad54', rock: '#ae9b69', ghost: '#887db6', dragon: '#7b83d5', dark: '#77717a', steel: '#8fa3b3', fairy: '#d990b5' };

async function invoke(command, args) {
  if (!WEB_DEMO) return tauriInvoke(command, args);
  const base = 'https://pokeapi.co/api/v2/';
  const getJson = async path => {
    const response = await fetch(`${base}${path}`);
    if (!response.ok) throw new Error(`PokéAPI respondió ${response.status}`);
    return response.json();
  };
  if (command === 'list_pokemon') {
    const offset = Math.max(0, Number(args.offset) || 0);
    if (offset >= FIRST_GEN_MAX_ID) return [];
    const limit = Math.min(Math.max(1, Number(args.limit) || PAGE_SIZE), 48, FIRST_GEN_MAX_ID - offset);
    const page = await getJson(`pokemon?offset=${offset}&limit=${limit}`);
    return page.results.map(entry => {
      const id = Number(entry.url.replace(/\/$/, '').split('/').pop());
      return { id, name: entry.name, image: pokemonAnimatedSprite(id) };
    }).filter(entry => entry.id >= 1 && entry.id <= FIRST_GEN_MAX_ID);
  }
  if (command === 'get_pokemon_detail') {
    const data = await getJson(`pokemon/${encodeURIComponent(args.identifier)}`);
    if (data.id < 1 || data.id > FIRST_GEN_MAX_ID) throw new Error('Esta Pokédex incluye solo la primera generación: Kanto, #001–#151.');
    const blackWhite = data.sprites.versions?.['generation-v']?.['black-white'];
    const image = blackWhite?.animated?.front_default || blackWhite?.front_default || pokemonAnimatedSprite(data.id);
    let description = 'No hay una descripción disponible para este Pokémon.';
    try {
      const species = await getJson(`pokemon-species/${data.id}`);
      const entry = species.flavor_text_entries.find(text => text.language.name === 'es') || species.flavor_text_entries.find(text => text.language.name === 'en');
      if (entry) description = entry.flavor_text.replace(/[\n\f]/g, ' ').replace(/\s+/g, ' ').trim();
    } catch { /* La ficha sigue disponible aunque no cargue la descripción. */ }
    return {
      id: data.id,
      name: data.name,
      image,
      types: data.types.map(entry => entry.type.name),
      height: data.height,
      weight: data.weight,
      abilities: data.abilities.map(entry => entry.ability.name),
      stats: data.stats.map(entry => ({ name: entry.stat.name, value: entry.base_stat })),
      description,
    };
  }
  throw new Error(`Comando desconocido: ${command}`);
}

const grid = document.querySelector('#pokemon-grid');
const searchInput = document.querySelector('#search-input');
const loadMoreButton = document.querySelector('#load-more');
const loadingLabel = document.querySelector('#loading-label');
const errorBanner = document.querySelector('#error-banner');
const modal = document.querySelector('#detail-modal');
const detailContent = document.querySelector('#detail-content');
let pokemon = [];
let offset = 0;
let activeView = 'all';
let isLoading = false;
let toastTimer;
let favorites = new Set();
let favoriteCache = {};
try { favorites = new Set(JSON.parse(localStorage.getItem('pokedex-favorites') || '[]').map(Number).filter(id => id >= 1 && id <= FIRST_GEN_MAX_ID)); } catch { favorites = new Set(); }
try { favoriteCache = JSON.parse(localStorage.getItem('pokedex-favorite-cache') || '{}'); } catch { favoriteCache = {}; }
favoriteCache = Object.fromEntries(Object.entries(favoriteCache).filter(([id]) => Number(id) >= 1 && Number(id) <= FIRST_GEN_MAX_ID));

function titleCase(value) { return value ? value[0].toUpperCase() + value.slice(1) : ''; }
function typeLabel(type) { return TYPE_LABELS[type] || titleCase(type); }
function pokemonImage(id) { return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/${id}.png`; }
function pokemonAnimatedSprite(id) { return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/${id}.gif`; }
function formatId(id) { return `#${String(id).padStart(3, '0')}`; }
function showError(message) { errorBanner.textContent = message; errorBanner.hidden = false; }
function clearError() { errorBanner.hidden = true; errorBanner.textContent = ''; }
function showToast(message) { const toast = document.querySelector('#toast'); toast.textContent = message; toast.classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('visible'), 2500); }

async function loadPage() {
  if (isLoading) return;
  isLoading = true; loadMoreButton.disabled = true; loadingLabel.hidden = false; clearError();
  try {
    const page = await invoke('list_pokemon', { offset, limit: PAGE_SIZE });
    pokemon = [...pokemon, ...page];
    if (offset === 0) {
      for (const id of favorites) {
        const saved = favoriteCache[id];
        if (saved && !pokemon.some(item => item.id === id)) pokemon.push({ ...saved, image: pokemonAnimatedSprite(id) });
      }
    }
    offset += page.length;
    if (page.length < PAGE_SIZE) loadMoreButton.hidden = true;
    document.querySelector('#nav-count').textContent = FIRST_GEN_MAX_ID;
    renderGrid();
  } catch (error) {
    showError(`No pudimos cargar la Pokédex. ${String(error)}`);
  } finally {
    isLoading = false; loadMoreButton.disabled = false; loadingLabel.hidden = true;
  }
}

function visiblePokemon() {
  const rawQuery = searchInput.value.trim().toLowerCase().replace(/^#/, '');
  const query = /^\d+$/.test(rawQuery) ? String(Number(rawQuery)) : rawQuery;
  let list = activeView === 'favorites' ? pokemon.filter(item => favorites.has(item.id)) : [...pokemon];
  if (query) list = list.filter(item => item.name.includes(query) || String(item.id).includes(query));
  if (document.querySelector('#sort-select').value === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  else list.sort((a, b) => a.id - b.id);
  return list;
}

function renderGrid() {
  const items = visiblePokemon();
  const isFavorites = activeView === 'favorites';
  document.querySelector('#section-title').innerHTML = `${isFavorites ? 'Tus favoritos' : 'Pokémon de Kanto'} <span class="heading-count" id="result-count">${items.length}</span>`;
  document.querySelector('#breadcrumb-current').textContent = isFavorites ? 'Favoritos' : 'Pokédex';
  document.querySelector('#favorite-count').textContent = favorites.size;
  document.querySelector('#empty-state').hidden = items.length > 0;
  document.querySelector('#load-more').hidden = isFavorites || searchInput.value.trim().length > 0 || pokemon.length === 0;
  grid.innerHTML = items.map(item => `
    <button class="pokemon-card" data-id="${item.id}" aria-label="Ver ${titleCase(item.name)}">
      <span class="card-topline"><span class="pokemon-number">${formatId(item.id)}</span><span class="card-mini-ball"><i></i></span></span>
      <span class="card-image-wrap"><span class="card-image-glow"></span><img src="${item.image || pokemonAnimatedSprite(item.id)}" alt="Sprite de ${titleCase(item.name)} (Pokémon Black/White)" loading="lazy" onerror="this.onerror=null;this.src='${pokemonImage(item.id)}'" /></span>
      <span class="card-name">${titleCase(item.name)}</span>
      <span class="card-bottom"><span class="card-type-dot"></span><span>Ver detalles</span><span class="card-arrow">↗</span></span>
      ${favorites.has(item.id) ? '<span class="favorite-mark">♥</span>' : ''}
    </button>`).join('');
  grid.querySelectorAll('.pokemon-card').forEach(card => card.addEventListener('click', () => openDetails(card.dataset.id)));
}

async function openDetails(identifier) {
  modal.hidden = false; document.body.classList.add('modal-open');
  detailContent.innerHTML = '<div class="detail-loading"><span class="spinner"></span><p>Consultando la Pokédex...</p></div>';
  try {
    const item = await invoke('get_pokemon_detail', { identifier: String(identifier) });
    if (!pokemon.some(entry => entry.id === item.id)) {
      pokemon.push({ id: item.id, name: item.name, image: item.image });
      document.querySelector('#nav-count').textContent = FIRST_GEN_MAX_ID;
    }
    renderGrid();
    renderDetails(item);
  } catch (error) {
    closeModal(); showToast(`No se pudo encontrar ese Pokémon. ${String(error)}`);
  }
}

function renderDetails(item) {
  const isFavorite = favorites.has(item.id);
  const stats = item.stats.map(stat => `<div class="stat-row"><span>${STAT_LABELS[stat.name] || titleCase(stat.name)}</span><strong>${stat.value}</strong><div class="stat-track"><i style="width:${Math.min(stat.value / 255 * 100, 100)}%"></i></div></div>`).join('');
  detailContent.innerHTML = `
    <div class="detail-visual" style="--type-color:${TYPE_TONES[item.types[0]] || '#a8b5c9'}">
      <div class="detail-number">${formatId(item.id)}</div>
      <div class="detail-ball-watermark"><span></span></div>
      <img src="${item.image}" alt="Sprite de ${titleCase(item.name)} (Pokémon Black/White)" onerror="this.onerror=null;this.src='${pokemonImage(item.id)}'" />
      <button class="detail-favorite ${isFavorite ? 'saved' : ''}" id="detail-favorite" aria-label="${isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}">${isFavorite ? '♥' : '♡'}</button>
    </div>
    <div class="detail-info">
      <div class="detail-overline">FICHA POKÉMON</div>
      <h2 id="detail-name">${titleCase(item.name)}</h2>
      <div class="type-list">${item.types.map(type => `<span class="type-pill" style="--type-color:${TYPE_TONES[type] || '#a8b5c9'}">${typeLabel(type)}</span>`).join('')}</div>
      <p class="detail-description">${item.description}</p>
      <div class="measurements"><div><span>ALTURA</span><strong>${(item.height / 10).toFixed(1)} <small>m</small></strong></div><div><span>PESO</span><strong>${(item.weight / 10).toFixed(1)} <small>kg</small></strong></div><div><span>HABILIDAD</span><strong class="ability-list">${item.abilities.map(titleCase).join(', ') || '—'}</strong></div></div>
      <div class="stats-heading"><h3>Estadísticas base</h3><span>MAX 255</span></div>
      <div class="stats-list">${stats}</div>
    </div>`;
  document.querySelector('#detail-favorite').addEventListener('click', () => toggleFavorite(item));
}

function toggleFavorite(item) {
  const id = item.id;
  if (favorites.has(id)) {
    favorites.delete(id);
    delete favoriteCache[id];
  } else {
    favorites.add(id);
    favoriteCache[id] = { id: item.id, name: item.name, image: item.image };
  }
  localStorage.setItem('pokedex-favorites', JSON.stringify([...favorites]));
  localStorage.setItem('pokedex-favorite-cache', JSON.stringify(favoriteCache));
  document.querySelector('#favorite-count').textContent = favorites.size;
  renderGrid();
  const detailButton = document.querySelector('#detail-favorite');
  if (detailButton) {
    const saved = favorites.has(id);
    detailButton.classList.toggle('saved', saved);
    detailButton.textContent = saved ? '♥' : '♡';
    detailButton.setAttribute('aria-label', saved ? 'Quitar de favoritos' : 'Añadir a favoritos');
  }
  showToast(favorites.has(id) ? 'Añadido a tus favoritos' : 'Quitado de tus favoritos');
}

function closeModal() { modal.hidden = true; document.body.classList.remove('modal-open'); }

async function submitSearch(query = searchInput.value) {
  const rawTerm = query.trim().replace(/^#/, '').toLowerCase();
  const term = /^\d+$/.test(rawTerm) ? String(Number(rawTerm)) : rawTerm;
  if (!term) return;
  const local = pokemon.find(item => item.name === term || String(item.id) === term);
  if (local) { await openDetails(local.id); return; }
  await openDetails(term);
}

loadMoreButton.addEventListener('click', loadPage);
searchInput.addEventListener('input', renderGrid);
searchInput.addEventListener('keydown', event => { if (event.key === 'Enter') submitSearch(); });
document.querySelector('#sort-select').addEventListener('change', renderGrid);
document.querySelectorAll('.nav-item').forEach(button => button.addEventListener('click', () => {
  activeView = button.dataset.view;
  document.querySelectorAll('.nav-item').forEach(item => item.classList.toggle('active', item === button));
  renderGrid();
}));
document.querySelectorAll('.example-search').forEach(button => button.addEventListener('click', () => { searchInput.value = button.dataset.search; renderGrid(); submitSearch(button.dataset.search); }));
document.querySelector('#modal-close').addEventListener('click', closeModal);
modal.addEventListener('click', event => { if (event.target.dataset.close) closeModal(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !modal.hidden) closeModal(); });

loadPage();
