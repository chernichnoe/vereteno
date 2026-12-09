/* =========================================================
   admin.js - редактор сайта «Черничное веретено»
   Локальный режим проверки + публикация через GitHub API
   ========================================================= */

const STORAGE_KEYS = {
  token: "chernichnoe_gh_token",
  repo: "chernichnoe_gh_repo",
  branch: "chernichnoe_gh_branch",
  preview: "chernichnoe_preview"
};

let state = null;
let mode = "local"; // "local" | "github"
let ghConfig = { token: "", repo: "", branch: "main" };

function detectGitHubRepo() {
  const host = window.location.hostname;
  if (!host.endsWith(".github.io")) return "";
  const owner = host.replace(/\.github\.io$/, "");
  const parts = window.location.pathname.split("/").filter(Boolean);
  const repo = parts.length > 0 ? parts[0] : `${owner}.github.io`;
  return `${owner}/${repo}`;
}

function parseMagicHash() {
  const hash = window.location.hash.replace(/^#/, "");
  if (!hash) return false;
  const params = new URLSearchParams(hash);
  const token = params.get("token");
  if (!token) return false;
  const repo = params.get("repo") || detectGitHubRepo() || localStorage.getItem(STORAGE_KEYS.repo) || "";
  const branch = params.get("branch") || "main";
  localStorage.setItem(STORAGE_KEYS.token, token.trim());
  if (repo) localStorage.setItem(STORAGE_KEYS.repo, repo.trim());
  localStorage.setItem(STORAGE_KEYS.branch, branch.trim());
  history.replaceState(null, "", window.location.pathname + window.location.search);
  return true;
}

function getByPath(obj, path) {
  return path.split(".").reduce((acc, k) => (acc && acc[k] !== undefined ? acc[k] : ""), obj);
}

function setByPath(obj, path, value) {
  const keys = path.split(".");
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!cur[keys[i]] || typeof cur[keys[i]] !== "object") cur[keys[i]] = {};
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = value;
}

function setStatus(text, cls = "") {
  const el = document.getElementById("save-status");
  if (!el) return;
  el.textContent = text;
  el.className = `save-status ${cls}`.trim();
}

function markDirty() {
  setStatus("Есть несохранённые правки", "is-dirty");
}

function compressImageFile(file, maxSide = 1400, quality = 0.84) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Не удалось открыть изображение"));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          if (width >= height) {
            height = Math.round((height * maxSide) / width);
            width = maxSide;
          } else {
            width = Math.round((width * maxSide) / height);
            height = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        const base64 = dataUrl.split(",")[1];
        const safeName = `photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
        resolve({ filename: `assets/${safeName}`, base64, dataUrl });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function buildPreviewPayload(rawState) {
  const copy = JSON.parse(JSON.stringify(rawState));
  if (copy.about?._pending?.dataUrl) {
    copy.about.photo = copy.about._pending.dataUrl;
    delete copy.about._pending;
  }
  (copy.categories?.items || []).forEach((item) => {
    if (item._pending?.dataUrl) {
      item.photo = item._pending.dataUrl;
      delete item._pending;
    }
  });
  (copy.works?.items || []).forEach((item) => {
    if (item._pending?.dataUrl) {
      item.photo = item._pending.dataUrl;
      delete item._pending;
    }
  });
  return copy;
}

function stripPendingForExport(rawState) {
  const copy = JSON.parse(JSON.stringify(rawState));
  if (copy.about?._pending) delete copy.about._pending;
  (copy.categories?.items || []).forEach((item) => delete item._pending);
  (copy.works?.items || []).forEach((item) => delete item._pending);
  return copy;
}

async function fetchInitialData() {
  if (mode === "github" && ghConfig.token && ghConfig.repo) {
    try {
      const url = `https://api.github.com/repos/${ghConfig.repo}/contents/data.json?ref=${ghConfig.branch}&t=${Date.now()}`;
      const res = await fetch(url, {
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${ghConfig.token}`,
          Accept: "application/vnd.github.raw"
        }
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn("GitHub API load fallback to local data.json", e);
    }
  }
  const res = await fetch(`./data.json?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

function bindSimpleFields() {
  const themeEl = document.getElementById("field-theme");
  const effectEl = document.getElementById("field-season-effect");
  const bannerEnEl = document.getElementById("field-banner-enabled");
  const bannerTextEl = document.getElementById("field-banner-text");
  const p1El = document.getElementById("field-about-p1");
  const p2El = document.getElementById("field-about-p2");

  themeEl.value = state.theme || "forest";
  effectEl.value = state.season?.effect || "none";
  bannerEnEl.checked = Boolean(state.season?.bannerEnabled);
  bannerTextEl.value = state.season?.bannerText || "";

  if (!Array.isArray(state.about.paragraphs)) state.about.paragraphs = ["", ""];
  p1El.value = state.about.paragraphs[0] || "";
  p2El.value = state.about.paragraphs[1] || "";

  themeEl.onchange = () => {
    state.theme = themeEl.value;
    markDirty();
  };
  effectEl.onchange = () => {
    state.season.effect = effectEl.value;
    markDirty();
  };
  bannerEnEl.onchange = () => {
    state.season.bannerEnabled = bannerEnEl.checked;
    markDirty();
  };
  bannerTextEl.oninput = () => {
    state.season.bannerText = bannerTextEl.value;
    markDirty();
  };
  p1El.oninput = () => {
    state.about.paragraphs[0] = p1El.value;
    markDirty();
  };
  p2El.oninput = () => {
    state.about.paragraphs[1] = p2El.value;
    markDirty();
  };

  document.querySelectorAll("[data-bind]").forEach((input) => {
    input.value = getByPath(state, input.dataset.bind) || "";
    input.oninput = () => {
      setByPath(state, input.dataset.bind, input.value);
      markDirty();
    };
  });

  const aboutImg = document.getElementById("about-photo-preview");
  const aboutInput = document.getElementById("about-photo-input");
  aboutImg.src = state.about?._pending?.dataUrl || state.about?.photo || "assets/master-dasha.jpg";
  aboutInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      state.about._pending = compressed;
      state.about.photo = compressed.filename;
      aboutImg.src = compressed.dataUrl;
      markDirty();
    } catch (err) {
      alert(err.message);
    }
  };
}

function renderCategoriesEditor() {
  const wrap = document.getElementById("categories-list");
  wrap.innerHTML = "";
  const items = state.categories?.items || [];

  items.forEach((item, idx) => {
    const card = document.createElement("div");
    card.className = "item-card";

    card.innerHTML = `
      <div class="item-card__head">
        <strong>Карточка ${idx + 1}</strong>
      </div>
      <div class="form-grid">
        <label><span>Надзаголовок</span><input type="text" data-k="eyebrow"></label>
        <label><span>Название</span><input type="text" data-k="title"></label>
      </div>
      <label><span>Описание</span><textarea rows="2" data-k="description"></textarea></label>
      <div class="photo-uploader">
        <img src="${item._pending?.dataUrl || item.photo || ""}" alt="" class="photo-thumb">
        <label class="btn btn-secondary btn-sm file-btn">
          Заменить фото
          <input type="file" accept="image/*" hidden>
        </label>
      </div>
    `;

    card.querySelectorAll("[data-k]").forEach((el) => {
      el.value = item[el.dataset.k] || "";
      el.oninput = () => {
        item[el.dataset.k] = el.value;
        markDirty();
      };
    });

    const thumb = card.querySelector(".photo-thumb");
    const fileInput = card.querySelector('input[type="file"]');
    fileInput.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const compressed = await compressImageFile(file);
      item._pending = compressed;
      item.photo = compressed.filename;
      thumb.src = compressed.dataUrl;
      markDirty();
    };

    wrap.appendChild(card);
  });
}

function moveItem(arr, index, delta) {
  const next = index + delta;
  if (next < 0 || next >= arr.length) return;
  const [moved] = arr.splice(index, 1);
  arr.splice(next, 0, moved);
}

function renderWorksEditor() {
  const wrap = document.getElementById("works-list");
  wrap.innerHTML = "";
  const items = state.works?.items || [];

  items.forEach((item, idx) => {
    const card = document.createElement("div");
    card.className = "item-card";

    card.innerHTML = `
      <div class="item-card__head">
        <strong>Работа ${idx + 1}: ${item.title || "Без названия"}</strong>
        <div class="item-card__actions">
          <button type="button" class="btn btn-secondary btn-sm" data-act="up">↑</button>
          <button type="button" class="btn btn-secondary btn-sm" data-act="down">↓</button>
          <button type="button" class="btn btn-danger btn-sm" data-act="del">Удалить</button>
        </div>
      </div>
      <div class="form-grid">
        <label><span>Название</span><input type="text" data-k="title"></label>
        <label><span>Подпись (вес, начинка)</span><input type="text" data-k="meta"></label>
        <label>
          <span>Категория фильтра</span>
          <select data-k="category">
            <option value="Торты">Торты</option>
            <option value="Пряники">Пряники</option>
            <option value="Зефир">Зефир</option>
          </select>
        </label>
      </div>
      <div class="photo-uploader">
        <img src="${item._pending?.dataUrl || item.photo || ""}" alt="" class="photo-thumb">
        <label class="btn btn-secondary btn-sm file-btn">
          Загрузить фото
          <input type="file" accept="image/*" hidden>
        </label>
      </div>
    `;

    card.querySelectorAll("[data-k]").forEach((el) => {
      el.value = item[el.dataset.k] || "Торты";
      el.oninput = () => {
        item[el.dataset.k] = el.value;
        markDirty();
      };
      el.onchange = () => {
        item[el.dataset.k] = el.value;
        markDirty();
      };
    });

    card.querySelector('[data-act="up"]').onclick = () => {
      moveItem(items, idx, -1);
      renderWorksEditor();
      markDirty();
    };
    card.querySelector('[data-act="down"]').onclick = () => {
      moveItem(items, idx, 1);
      renderWorksEditor();
      markDirty();
    };
    card.querySelector('[data-act="del"]').onclick = () => {
      items.splice(idx, 1);
      renderWorksEditor();
      markDirty();
    };

    const thumb = card.querySelector(".photo-thumb");
    const fileInput = card.querySelector('input[type="file"]');
    fileInput.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const compressed = await compressImageFile(file);
      item._pending = compressed;
      item.photo = compressed.filename;
      thumb.src = compressed.dataUrl;
      markDirty();
    };

    wrap.appendChild(card);
  });
}

function renderOrderEditor() {
  const stepsWrap = document.getElementById("steps-list");
  stepsWrap.innerHTML = "";
  (state.order?.steps || []).forEach((step, idx) => {
    const card = document.createElement("div");
    card.className = "item-card";
    card.innerHTML = `
      <div class="item-card__head"><strong>Шаг ${idx + 1}</strong></div>
      <div class="form-grid">
        <label><span>Номер</span><input type="text" data-k="num"></label>
        <label><span>Заголовок</span><input type="text" data-k="title"></label>
      </div>
      <label><span>Текст</span><textarea rows="2" data-k="text"></textarea></label>
    `;
    card.querySelectorAll("[data-k]").forEach((el) => {
      el.value = step[el.dataset.k] || "";
      el.oninput = () => {
        step[el.dataset.k] = el.value;
        markDirty();
      };
    });
    stepsWrap.appendChild(card);
  });

  const pricesWrap = document.getElementById("prices-list");
  pricesWrap.innerHTML = "";
  const prices = state.order?.prices || [];
  prices.forEach((price, idx) => {
    const card = document.createElement("div");
    card.className = "item-card";
    card.innerHTML = `
      <div class="item-card__head">
        <strong>Категория ${idx + 1}: ${price.title || "Без названия"}</strong>
        <div class="item-card__actions">
          <button type="button" class="btn btn-secondary btn-sm" data-act="up">↑</button>
          <button type="button" class="btn btn-secondary btn-sm" data-act="down">↓</button>
          <button type="button" class="btn btn-danger btn-sm" data-act="del">Удалить</button>
        </div>
      </div>
      <div class="form-grid">
        <label><span>Категория</span><input type="text" data-k="title"></label>
        <label><span>Актуальная цена</span><input type="text" data-k="price"></label>
        <label><span>Старая цена (зачёркнутая, опционально)</span><input type="text" data-k="oldPrice"></label>
        <label><span>Плашка скидки (опционально)</span><input type="text" data-k="discountText" placeholder="Например: -15%"></label>
      </div>
    `;
    card.querySelectorAll("[data-k]").forEach((el) => {
      el.value = price[el.dataset.k] || "";
      el.oninput = () => {
        price[el.dataset.k] = el.value;
        markDirty();
      };
    });
    card.querySelector('[data-act="up"]').onclick = () => {
      moveItem(prices, idx, -1);
      renderOrderEditor();
      markDirty();
    };
    card.querySelector('[data-act="down"]').onclick = () => {
      moveItem(prices, idx, 1);
      renderOrderEditor();
      markDirty();
    };
    card.querySelector('[data-act="del"]').onclick = () => {
      prices.splice(idx, 1);
      renderOrderEditor();
      markDirty();
    };
    pricesWrap.appendChild(card);
  });
}

function ensureCtaButtons() {
  if (!state.cta || typeof state.cta !== "object") state.cta = {};
  if (!Array.isArray(state.cta.buttons)) {
    state.cta.buttons = [
      {
        label: state.cta.tgButtonText || "Написать в Telegram",
        url: state.contacts?.telegramUrl || "https://t.me/my_life_di",
        style: "gold"
      },
      {
        label: state.cta.vkButtonText || "Написать во ВКонтакте",
        url: state.contacts?.vkUrl || "https://vk.ru/chernichnoe.vereteno",
        style: "ghost"
      }
    ];
  }
}

function renderCtaButtonsEditor() {
  ensureCtaButtons();
  const wrap = document.getElementById("cta-buttons-list");
  if (!wrap) return;
  wrap.innerHTML = "";
  const buttons = state.cta.buttons;

  buttons.forEach((btnItem, idx) => {
    const card = document.createElement("div");
    card.className = "item-card";
    card.innerHTML = `
      <div class="item-card__head">
        <strong>Кнопка ${idx + 1}: ${btnItem.label || "Новая кнопка"}</strong>
        <div class="item-card__actions">
          <button type="button" class="btn btn-secondary btn-sm" data-act="up">↑</button>
          <button type="button" class="btn btn-secondary btn-sm" data-act="down">↓</button>
          <button type="button" class="btn btn-danger btn-sm" data-act="del">Удалить</button>
        </div>
      </div>
      <div class="form-grid">
        <label><span>Название кнопки</span><input type="text" data-k="label" placeholder="Введите название кнопки"></label>
        <label><span>Ссылка (куда ведёт)</span><input type="url" data-k="url" placeholder="https://..."></label>
        <label>
          <span>Вид кнопки</span>
          <select data-k="style">
            <option value="gold">Золотая заливка</option>
            <option value="ghost">С рамкой (контурная)</option>
          </select>
        </label>
      </div>
    `;

    card.querySelectorAll("[data-k]").forEach((el) => {
      el.value = btnItem[el.dataset.k] || (el.dataset.k === "style" ? "ghost" : "");
      el.oninput = () => {
        btnItem[el.dataset.k] = el.value;
        markDirty();
      };
      el.onchange = () => {
        btnItem[el.dataset.k] = el.value;
        markDirty();
      };
    });

    card.querySelector('[data-act="up"]').onclick = () => {
      moveItem(buttons, idx, -1);
      renderCtaButtonsEditor();
      markDirty();
    };
    card.querySelector('[data-act="down"]').onclick = () => {
      moveItem(buttons, idx, 1);
      renderCtaButtonsEditor();
      markDirty();
    };
    card.querySelector('[data-act="del"]').onclick = () => {
      buttons.splice(idx, 1);
      renderCtaButtonsEditor();
      markDirty();
    };

    wrap.appendChild(card);
  });
}

function renderReviewsEditor() {
  const wrap = document.getElementById("reviews-list");
  wrap.innerHTML = "";
  const items = state.reviews?.items || [];

  items.forEach((item, idx) => {
    const card = document.createElement("div");
    card.className = "item-card";
    card.innerHTML = `
      <div class="item-card__head">
        <strong>Отзыв ${idx + 1}</strong>
        <div class="item-card__actions">
          <button type="button" class="btn btn-secondary btn-sm" data-act="up">↑</button>
          <button type="button" class="btn btn-secondary btn-sm" data-act="down">↓</button>
          <button type="button" class="btn btn-danger btn-sm" data-act="del">Удалить</button>
        </div>
      </div>
      <label><span>Текст отзыва</span><textarea rows="3" data-k="text"></textarea></label>
      <div class="form-grid">
        <label><span>Имя автора</span><input type="text" data-k="author"></label>
        <label><span>Повод / заказ</span><input type="text" data-k="meta"></label>
      </div>
    `;

    card.querySelectorAll("[data-k]").forEach((el) => {
      el.value = item[el.dataset.k] || "";
      el.oninput = () => {
        item[el.dataset.k] = el.value;
        markDirty();
      };
    });

    card.querySelector('[data-act="up"]').onclick = () => {
      moveItem(items, idx, -1);
      renderReviewsEditor();
      markDirty();
    };
    card.querySelector('[data-act="down"]').onclick = () => {
      moveItem(items, idx, 1);
      renderReviewsEditor();
      markDirty();
    };
    card.querySelector('[data-act="del"]').onclick = () => {
      items.splice(idx, 1);
      renderReviewsEditor();
      markDirty();
    };

    wrap.appendChild(card);
  });
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function ghGetSha(path) {
  const url = `https://api.github.com/repos/${ghConfig.repo}/contents/${path}?ref=${ghConfig.branch}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${ghConfig.token}`,
      Accept: "application/vnd.github+json"
    }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const data = await res.json();
  return data.sha;
}

async function ghPutFile(path, base64Content, message) {
  const sha = await ghGetSha(path);
  const url = `https://api.github.com/repos/${ghConfig.repo}/contents/${path}`;
  const body = {
    message,
    content: base64Content,
    branch: ghConfig.branch
  };
  if (sha) body.sha = sha;
  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${ghConfig.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Ошибка сохранения ${path}: ${res.status} ${err}`);
  }
}

async function saveToGitHub() {
  if (mode !== "github" || !ghConfig.token || !ghConfig.repo) {
    localStorage.setItem(STORAGE_KEYS.preview, JSON.stringify(buildPreviewPayload(state)));
    setStatus("Черновик сохранён в браузере (для сайта нажмите Предпросмотр или Скачать копию)", "is-ok");
    return;
  }

  const saveBtn = document.getElementById("btn-save");
  saveBtn.disabled = true;
  setStatus("Сохраняю на сайте...", "is-dirty");

  try {
    const pendingList = [];
    if (state.about?._pending) pendingList.push(state.about);
    (state.categories?.items || []).forEach((i) => i._pending && pendingList.push(i));
    (state.works?.items || []).forEach((i) => i._pending && pendingList.push(i));

    for (const item of pendingList) {
      await ghPutFile(item._pending.filename, item._pending.base64, `Обновление фото ${item._pending.filename}`);
      delete item._pending;
    }

    const cleanJson = JSON.stringify(stripPendingForExport(state), null, 2);
    await ghPutFile("data.json", utf8ToBase64(cleanJson), "Обновление контента из админки");

    setStatus("Изменения сохранены на сайте!", "is-ok");
  } catch (err) {
    console.error(err);
    setStatus(err.message, "is-err");
  } finally {
    saveBtn.disabled = false;
  }
}

function setupTabs() {
  const buttons = document.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".tab-panel");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      buttons.forEach((b) => b.classList.toggle("is-active", b === btn));
      panels.forEach((p) => {
        p.hidden = p.dataset.panel !== target;
      });
    });
  });
}

async function enterEditor(selectedMode) {
  mode = selectedMode;
  document.getElementById("auth-screen").hidden = true;
  document.getElementById("editor-screen").hidden = false;
  document.getElementById("mode-badge").textContent =
    mode === "github" ? "Подключено к сайту" : "Режим проверки (локально)";

  state = await fetchInitialData();
  bindSimpleFields();
  renderCategoriesEditor();
  renderWorksEditor();
  renderOrderEditor();
  renderReviewsEditor();
  renderCtaButtonsEditor();
  setupTabs();

  document.getElementById("btn-add-price").onclick = () => {
    if (!Array.isArray(state.order.prices)) state.order.prices = [];
    state.order.prices.push({
      title: "Новая категория",
      price: "от 1 000 ₽",
      oldPrice: "",
      discountText: ""
    });
    renderOrderEditor();
    markDirty();
  };

  document.getElementById("btn-add-cta-button").onclick = () => {
    ensureCtaButtons();
    state.cta.buttons.push({
      label: "",
      url: "",
      style: "ghost"
    });
    renderCtaButtonsEditor();
    markDirty();
  };

  document.getElementById("btn-add-work").onclick = () => {
    state.works.items.push({
      title: "Новая работа",
      meta: "описание · вес",
      category: "Торты",
      photo: "assets/work-cake-anniversary.jpg"
    });
    renderWorksEditor();
    markDirty();
  };

  document.getElementById("btn-add-review").onclick = () => {
    state.reviews.items.push({
      text: "Текст нового отзыва",
      author: "- Имя",
      meta: "повод заказа"
    });
    renderReviewsEditor();
    markDirty();
  };

  document.getElementById("btn-preview").onclick = () => {
    localStorage.setItem(STORAGE_KEYS.preview, JSON.stringify(buildPreviewPayload(state)));
    window.open("index.html?preview=1", "_blank");
  };

  document.getElementById("btn-download").onclick = () => {
    const clean = JSON.stringify(stripPendingForExport(state), null, 2);
    const blob = new Blob([clean], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "data.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  document.getElementById("btn-save").onclick = saveToGitHub;
}

document.addEventListener("DOMContentLoaded", () => {
  const fromMagic = parseMagicHash();
  const savedToken = localStorage.getItem(STORAGE_KEYS.token);
  const savedRepo = localStorage.getItem(STORAGE_KEYS.repo) || detectGitHubRepo();
  const savedBranch = localStorage.getItem(STORAGE_KEYS.branch) || "main";

  if (fromMagic || (savedToken && savedRepo)) {
    ghConfig = { token: savedToken || "", repo: savedRepo || "", branch: savedBranch };
    enterEditor("github");
    return;
  }

  document.getElementById("btn-local-mode").onclick = () => enterEditor("local");
  document.getElementById("btn-connect-gh").onclick = () => {
    const token = document.getElementById("auth-token").value.trim();
    const repo = document.getElementById("auth-repo").value.trim();
    const branch = document.getElementById("auth-branch").value.trim() || "main";
    if (!token || !repo) {
      alert("Укажите ключ доступа и адрес проекта.");
      return;
    }
    localStorage.setItem(STORAGE_KEYS.token, token);
    localStorage.setItem(STORAGE_KEYS.repo, repo);
    localStorage.setItem(STORAGE_KEYS.branch, branch);
    ghConfig = { token, repo, branch };
    enterEditor("github");
  };
});
