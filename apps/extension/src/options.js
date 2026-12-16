import { loadSettings, saveSettings } from "./settings.js";

const apiInput = /** @type {HTMLInputElement} */ (document.getElementById("api"));
const webInput = /** @type {HTMLInputElement} */ (document.getElementById("web"));
const saveButton = /** @type {HTMLButtonElement} */ (document.getElementById("save"));
const errorBox = /** @type {HTMLElement} */ (document.getElementById("error"));
const statusBox = /** @type {HTMLElement} */ (document.getElementById("status"));

async function load() {
  const stored = await loadSettings(chrome.storage.local);
  apiInput.value = stored.apiUrl;
  webInput.value = stored.webUrl;
}

async function save() {
  errorBox.textContent = "";
  statusBox.textContent = "";
  const saved = await saveSettings(chrome.storage.local, {
    apiUrl: apiInput.value,
    webUrl: webInput.value,
  });
  if (!saved.saved) {
    apiInput.setAttribute("aria-invalid", saved.errors.apiUrl ? "true" : "false");
    webInput.setAttribute("aria-invalid", saved.errors.webUrl ? "true" : "false");
    errorBox.textContent = [saved.errors.apiUrl, saved.errors.webUrl].filter(Boolean).join(" ");
    return;
  }
  apiInput.value = saved.settings.apiUrl;
  webInput.value = saved.settings.webUrl;
  apiInput.removeAttribute("aria-invalid");
  webInput.removeAttribute("aria-invalid");
  statusBox.textContent = "Settings saved.";
}

saveButton.addEventListener("click", () => void save());
void load();
