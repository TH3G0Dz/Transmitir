const sources = document.getElementById("sources");
const refresh = document.getElementById("refresh");
const status = document.getElementById("sourceStatus");

function render(items) {
  sources.replaceChildren();
  status.textContent = items.length
    ? `${items.length} ${items.length === 1 ? "fonte disponível" : "fontes disponíveis"}`
    : "Nenhuma fonte disponível. Abra ou restaure uma janela e atualize a lista.";
  for (const item of items) {
    const button = document.createElement("button");
    button.className = "source";
    button.type = "button";
    const image = document.createElement("img");
    image.src = item.thumbnail;
    image.alt = "";
    const label = document.createElement("span");
    label.className = "source-name";
    label.textContent = item.name;
    const kind = document.createElement("span");
    kind.className = "source-kind";
    kind.textContent = item.id.startsWith("screen:") ? "Tela inteira" : "Janela";
    button.append(image, label, kind);
    button.addEventListener("click", () => window.desktopApp.selectSource(item.id));
    sources.append(button);
  }
}

window.desktopApp.onSources(render);
refresh.addEventListener("click", async () => {
  refresh.disabled = true;
  refresh.textContent = "Atualizando…";
  try { render(await window.desktopApp.refreshSources()); }
  catch { status.textContent = "Não foi possível atualizar as fontes. Tente novamente."; }
  finally { refresh.disabled = false; refresh.textContent = "Atualizar"; }
});

document.getElementById("cancel").addEventListener("click", () => window.desktopApp.cancelSource());
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") window.desktopApp.cancelSource();
});
