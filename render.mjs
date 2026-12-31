// SPDX-License-Identifier: AGPL-3.0-or-later

const labels = {
  de: { title: "Spieleschrank", play: "Spielen", empty: "Noch keine Spiele im Regal." },
  en: { title: "Game shelf", play: "Play", empty: "No games yet." },
};

function escape(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function card(game, language, index) {
  const path = "/" + encodeURIComponent(game.slug) + "/";
  const theme =
    game.theme === "bus" || game.theme === "cat" ? game.theme : ["mint", "plum", "sun"][index % 3];
  const art = theme === "bus" || theme === "cat" ? theme : "confetti";
  const icon = String(game.icon);
  const image =
    game.slug && icon.startsWith(path)
      ? `<img src="${escape(icon)}" width="512" height="512" alt="">`
      : "";
  return `<a class="box ${theme}" href="${escape(path)}">
    <div class="cover">
      <svg class="scene" viewBox="0 0 340 226" preserveAspectRatio="${theme === "bus" ? "none" : "xMidYMid slice"}" aria-hidden="true">
        <use href="#${art}"/>
      </svg>
      ${image}
    </div>
    <div class="details">
      <h2>${escape(game.title)}</h2>
      <p>${escape(game[language])}</p>
      <span class="play">${labels[language].play}</span>
    </div>
    <span class="bracket" aria-hidden="true"></span>
  </a>`;
}

export function render(template, language, games) {
  const lang = language === "de" ? "de" : "en";
  const cards = games.map((game, i) => card(game, lang, i));
  const shelves = [];
  for (let i = 0; i < cards.length; i += 2) {
    shelves.push(`<div class="shelf">
      ${i === 0 ? '<svg class="prop" viewBox="0 0 140 175" aria-hidden="true"><use href="#plant"/></svg>' : ""}
      ${cards.slice(i, i + 2).join("")}
      ${i === 0 ? '<svg class="prop blocks" viewBox="0 0 140 150" aria-hidden="true"><use href="#blocks"/></svg>' : ""}
      <div class="plank" aria-hidden="true"></div>
    </div>`);
  }
  const content = shelves.join("") || `<p class="empty">${labels[lang].empty}</p>`;
  return template
    .replace("{{LANG}}", lang)
    .replace("{{DE_CURRENT}}", lang === "de" ? "page" : "false")
    .replace("{{EN_CURRENT}}", lang === "en" ? "page" : "false")
    .replaceAll("{{TITLE}}", labels[lang].title)
    .replace("{{SHELVES}}", () => content);
}
