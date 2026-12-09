/* =========================================================
   app.js - рендер сайта «Черничное веретено» из data.json,
   предпросмотр из админки, фильтры, лайтбокс, Telegram-фолбек и сезонные эффекты
   ========================================================= */

const PREVIEW_STORAGE_KEY = "chernichnoe_preview";

let appData = null;
let activeCategory = "Все";
let mobileShowAll = false;
let currentFilteredWorks = [];
let lightboxIndex = 0;

function detectGitHubInfo() {
  const host = window.location.hostname;
  if (!host.endsWith(".github.io")) return null;
  const owner = host.replace(/\.github\.io$/, "");
  const parts = window.location.pathname.split("/").filter(Boolean);
  const repo = parts.length > 0 ? parts[0] : `${owner}.github.io`;
  return { owner, repo };
}

function getRawBaseUrl() {
  const gh = detectGitHubInfo();
  if (!gh) return "";
  return `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/main`;
}

function resolveImgFallback(imgEl, src) {
  if (!src || src.startsWith("data:") || src.startsWith("http")) return;
  const rawBase = getRawBaseUrl();
  if (!rawBase) return;
  imgEl.addEventListener(
    "error",
    () => {
      if (imgEl.dataset.fallbackTried) return;
      imgEl.dataset.fallbackTried = "1";
      imgEl.src = `${rawBase}/${src.replace(/^\.?\//, "")}?t=${Date.now()}`;
    },
    { once: true }
  );
}

function getByPath(obj, path) {
  return path.split(".").reduce((acc, key) => (acc && acc[key] !== undefined ? acc[key] : undefined), obj);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function buildTelegramUrl(contacts, customText) {
  const user = (contacts?.telegramUsername || "my_life_di").replace(/^@/, "");
  const base = contacts?.telegramUrl || `https://t.me/${user}`;
  const msg = customText || contacts?.telegramPrefill || "";
  if (!msg) return base;
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}text=${encodeURIComponent(msg)}`;
}

async function loadData() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("preview") === "1") {
    const rawPreview = localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (rawPreview) {
      try {
        const parsed = JSON.parse(rawPreview);
        const bar = document.getElementById("preview-bar");
        if (bar) bar.hidden = false;
        const exitBtn = document.getElementById("preview-exit");
        if (exitBtn) {
          exitBtn.addEventListener("click", () => {
            window.location.href = window.location.pathname;
          });
        }
        return parsed;
      } catch (e) {
        console.warn("Invalid preview JSON in localStorage", e);
      }
    }
  }

  const gh = detectGitHubInfo();
  if (gh) {
    try {
      const apiRes = await fetch(
        `https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/data.json?ref=main&t=${Date.now()}`,
        {
          cache: "no-store",
          headers: { Accept: "application/vnd.github.raw" }
        }
      );
      if (apiRes.ok) return await apiRes.json();
    } catch (e) {
      console.warn("GitHub API data.json fallback to raw", e);
    }
  }

  const rawBase = getRawBaseUrl();
  if (rawBase) {
    try {
      const res = await fetch(`${rawBase}/data.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn("Raw GitHub data.json fallback to local", e);
    }
  }

  const localRes = await fetch(`./data.json?t=${Date.now()}`, { cache: "no-store" });
  if (!localRes.ok) throw new Error(`HTTP ${localRes.status}`);
  return await localRes.json();
}

function applyThemeAndMeta(data) {
  const theme = data.theme || "forest";
  document.documentElement.setAttribute("data-theme", theme);
  if (data.site?.title) document.title = data.site.title;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc && data.site?.description) {
    metaDesc.setAttribute("content", data.site.description);
  }
}

function renderPromoBanner(data) {
  const banner = document.getElementById("promo-banner");
  const textEl = document.getElementById("promo-banner-text");
  const closeBtn = document.getElementById("promo-banner-close");
  if (!banner || !textEl) return;

  const enabled = Boolean(data.season?.bannerEnabled && data.season?.bannerText);
  banner.hidden = !enabled;
  if (enabled) {
    textEl.textContent = data.season.bannerText;
  }
  if (closeBtn && !closeBtn.dataset.bound) {
    closeBtn.dataset.bound = "1";
    closeBtn.addEventListener("click", () => {
      banner.hidden = true;
    });
  }
}

function renderDataFields(data) {
  document.querySelectorAll("[data-field]").forEach((node) => {
    const val = getByPath(data, node.dataset.field);
    if (typeof val === "string") {
      node.textContent = val;
    }
  });
}

function renderCategories(data) {
  const grid = document.getElementById("bake-grid");
  if (!grid) return;
  grid.innerHTML = "";

  const items = Array.isArray(data.categories?.items) ? data.categories.items : [];
  items.forEach((item) => {
    const card = el("article", "bake-card");

    const photoWrap = el("div", "bake-card__photo-wrap");
    if (item.photo) {
      const img = el("img", "bake-card__photo");
      img.src = item.photo;
      img.alt = item.title || "";
      img.loading = "lazy";
      resolveImgFallback(img, item.photo);
      photoWrap.appendChild(img);
    }

    card.appendChild(photoWrap);
    card.appendChild(el("p", "eyebrow eyebrow--bronze", item.eyebrow || ""));
    card.appendChild(el("h3", "bake-card__title", item.title || ""));
    card.appendChild(el("p", "bake-card__desc", item.description || ""));
    grid.appendChild(card);
  });
}

function renderWorksFilters(data) {
  const wrap = document.getElementById("works-filters");
  if (!wrap) return;
  wrap.innerHTML = "";

  const items = Array.isArray(data.works?.items) ? data.works.items : [];
  const categories = ["Все"];
  items.forEach((item) => {
    const cat = (item.category || "").trim();
    if (cat && !categories.includes(cat)) categories.push(cat);
  });

  if (!categories.includes(activeCategory)) activeCategory = "Все";

  categories.forEach((cat) => {
    const btn = el("button", `filter-pill${cat === activeCategory ? " is-active" : ""}`, cat);
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", cat === activeCategory ? "true" : "false");
    btn.addEventListener("click", () => {
      activeCategory = cat;
      mobileShowAll = false;
      renderWorksFilters(data);
      renderWorksGrid(data);
    });
    wrap.appendChild(btn);
  });
}

function renderWorksGrid(data) {
  const grid = document.getElementById("works-grid");
  const moreBtn = document.getElementById("works-more-btn");
  if (!grid) return;
  grid.innerHTML = "";

  const allItems = Array.isArray(data.works?.items) ? data.works.items : [];
  currentFilteredWorks =
    activeCategory === "Все"
      ? allItems
      : allItems.filter((item) => (item.category || "").trim() === activeCategory);

  const isMobile = window.innerWidth <= 768;
  const limit = Number(data.works?.mobileInitialCount) || 6;
  const shouldClamp = isMobile && !mobileShowAll && currentFilteredWorks.length > limit;
  const visibleItems = shouldClamp ? currentFilteredWorks.slice(0, limit) : currentFilteredWorks;

  visibleItems.forEach((item, idx) => {
    const card = el("article", "work-card");
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `${item.title || "Работа"} - открыть крупно`);

    const photoWrap = el("div", "work-card__photo-wrap");
    if (item.photo) {
      const img = el("img", "work-card__photo");
      img.src = item.photo;
      img.alt = item.title || "";
      img.loading = "lazy";
      resolveImgFallback(img, item.photo);
      photoWrap.appendChild(img);
    }

    card.appendChild(photoWrap);
    card.appendChild(el("h3", "work-card__title", item.title || ""));
    card.appendChild(el("p", "work-card__meta", item.meta || ""));

    const open = () => openLightbox(idx);
    card.addEventListener("click", open);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });

    grid.appendChild(card);
  });

  if (moreBtn) {
    moreBtn.hidden = !shouldClamp;
    if (!moreBtn.dataset.bound) {
      moreBtn.dataset.bound = "1";
      moreBtn.addEventListener("click", () => {
        mobileShowAll = true;
        renderWorksGrid(appData);
      });
    }
  }
}

function renderOrder(data) {
  const stepsGrid = document.getElementById("steps-grid");
  if (stepsGrid) {
    stepsGrid.innerHTML = "";
    const steps = Array.isArray(data.order?.steps) ? data.order.steps : [];
    steps.forEach((step, idx) => {
      const card = el("article", "step-card");
      card.appendChild(el("p", "step-card__num", step.num || String(idx + 1)));
      card.appendChild(el("h3", "step-card__title", step.title || ""));
      card.appendChild(el("p", "step-card__text", step.text || ""));
      stepsGrid.appendChild(card);
    });
  }

  const pricesGrid = document.getElementById("prices-grid");
  if (pricesGrid) {
    pricesGrid.innerHTML = "";
    const prices = Array.isArray(data.order?.prices) ? data.order.prices : [];
    prices.forEach((item) => {
      const row = el("div", "price-item");
      const head = el("div", "price-item__head");
      head.appendChild(el("h3", "price-item__title", item.title || ""));
      if (item.discountText) {
        head.appendChild(el("span", "price-item__discount", item.discountText));
      }

      const values = el("div", "price-item__values");
      values.appendChild(el("p", "price-item__value", item.price || ""));
      if (item.oldPrice) {
        values.appendChild(el("span", "price-item__old", item.oldPrice));
      }

      row.appendChild(head);
      row.appendChild(values);
      pricesGrid.appendChild(row);
    });
  }
}

function renderAbout(data) {
  const photoEl = document.getElementById("about-photo");
  if (photoEl && data.about?.photo) {
    photoEl.src = data.about.photo;
    resolveImgFallback(photoEl, data.about.photo);
  }

  const parasWrap = document.getElementById("about-paragraphs");
  if (parasWrap) {
    parasWrap.innerHTML = "";
    const paragraphs = Array.isArray(data.about?.paragraphs) ? data.about.paragraphs : [];
    paragraphs.forEach((text) => {
      if (text) parasWrap.appendChild(el("p", "", text));
    });
  }
}

function renderReviews(data) {
  const grid = document.getElementById("reviews-grid");
  if (!grid) return;
  grid.innerHTML = "";

  const items = Array.isArray(data.reviews?.items) ? data.reviews.items : [];
  items.forEach((item) => {
    const note = el("article", "review-note");
    note.appendChild(el("div", "review-note__tape"));
    note.appendChild(el("p", "review-note__quote", "“"));
    note.appendChild(el("p", "review-note__text", item.text || ""));
    note.appendChild(el("p", "review-note__author", item.author || ""));
    note.appendChild(el("p", "review-note__meta", item.meta || ""));
    grid.appendChild(note);
  });
}

function renderContactsAndFooter(data) {
  const contacts = data.contacts || {};
  const tgUrl = buildTelegramUrl(contacts);
  const vkUrl = contacts.vkUrl || "https://vk.ru/chernichnoe.vereteno";

  const headerCta = document.getElementById("header-cta");
  if (headerCta) {
    headerCta.href = contacts.headerButtonTarget === "tg" ? tgUrl : vkUrl;
  }

  const worksCta = document.getElementById("works-cta");
  if (worksCta) {
    worksCta.href = vkUrl;
  }

  const buttonsWrap = document.getElementById("contacts-buttons");
  if (buttonsWrap) {
    buttonsWrap.innerHTML = "";
    const btns =
      Array.isArray(data.cta?.buttons) && data.cta.buttons.length
        ? data.cta.buttons
        : [
            { label: data.cta?.tgButtonText || "Написать в Telegram", url: tgUrl, style: "gold" },
            { label: data.cta?.vkButtonText || "Написать во ВКонтакте", url: vkUrl, style: "ghost" }
          ];

    btns.forEach((b) => {
      if (!b.label && !b.url) return;
      const a = el("a", `btn ${b.style === "ghost" ? "btn-ghost-dark" : "btn-gold"}`, b.label || "Написать");
      let href = (b.url || "#").trim();
      if (href.startsWith("https://t.me/") && !href.includes("text=") && contacts.telegramPrefill) {
        const sep = href.includes("?") ? "&" : "?";
        href = `${href}${sep}text=${encodeURIComponent(contacts.telegramPrefill)}`;
      }
      a.href = href;
      if (/^https?:\/\//i.test(href)) {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
      buttonsWrap.appendChild(a);
    });
  }

  const footerVk = document.getElementById("footer-vk");
  if (footerVk) {
    footerVk.href = vkUrl;
    footerVk.textContent = contacts.vkLabel || "ВКонтакте";
  }

  const footerTg = document.getElementById("footer-tg");
  if (footerTg) {
    footerTg.href = tgUrl;
    footerTg.textContent = contacts.telegramLabel || "Telegram";
  }

  const metaEl = document.getElementById("contacts-meta");
  if (metaEl) {
    const parts = [];
    if (contacts.phone) parts.push(`Телефон ${contacts.phone}`);
    if (contacts.pickupNote) parts.push(contacts.pickupNote);
    if (contacts.deliveryNote) parts.push(contacts.deliveryNote);
    metaEl.textContent = parts.join(" · ");
  }

  const legalEl = document.getElementById("footer-legal");
  if (legalEl) {
    const legal = (data.site?.legalInfo || "").trim();
    legalEl.textContent = legal;
    legalEl.hidden = !legal;
  }

  const footnoteEl = document.getElementById("footer-footnote");
  if (footnoteEl) {
    const footnote = (data.site?.footnote || "").trim();
    footnoteEl.textContent = footnote;
    footnoteEl.hidden = !footnote;
  }
}

/* Lightbox */
function openLightbox(index) {
  if (!currentFilteredWorks.length) return;
  lightboxIndex = (index + currentFilteredWorks.length) % currentFilteredWorks.length;
  updateLightboxContent();
  const lb = document.getElementById("lightbox");
  if (lb) {
    lb.hidden = false;
    document.body.style.overflow = "hidden";
  }
}

function closeLightbox() {
  const lb = document.getElementById("lightbox");
  if (lb) lb.hidden = true;
  document.body.style.overflow = "";
}

function updateLightboxContent() {
  const item = currentFilteredWorks[lightboxIndex];
  if (!item) return;
  const img = document.getElementById("lightbox-img");
  const title = document.getElementById("lightbox-title");
  const meta = document.getElementById("lightbox-meta");
  if (img) {
    img.src = item.photo || "";
    img.alt = item.title || "";
    resolveImgFallback(img, item.photo);
  }
  if (title) title.textContent = item.title || "";
  if (meta) meta.textContent = item.meta || "";
}

function bindLightbox() {
  const lb = document.getElementById("lightbox");
  const closeBtn = document.getElementById("lightbox-close");
  const prevBtn = document.getElementById("lightbox-prev");
  const nextBtn = document.getElementById("lightbox-next");
  if (!lb || lb.dataset.bound) return;
  lb.dataset.bound = "1";

  closeBtn?.addEventListener("click", closeLightbox);
  prevBtn?.addEventListener("click", () => {
    lightboxIndex = (lightboxIndex - 1 + currentFilteredWorks.length) % currentFilteredWorks.length;
    updateLightboxContent();
  });
  nextBtn?.addEventListener("click", () => {
    lightboxIndex = (lightboxIndex + 1) % currentFilteredWorks.length;
    updateLightboxContent();
  });
  lb.addEventListener("click", (e) => {
    if (e.target === lb) closeLightbox();
  });
  document.addEventListener("keydown", (e) => {
    if (lb.hidden) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") {
      lightboxIndex = (lightboxIndex - 1 + currentFilteredWorks.length) % currentFilteredWorks.length;
      updateLightboxContent();
    }
    if (e.key === "ArrowRight") {
      lightboxIndex = (lightboxIndex + 1) % currentFilteredWorks.length;
      updateLightboxContent();
    }
  });
}

/* Mobile Telegram intercept + fallback toast */
function setupTelegramMobileIntercept(data) {
  const username = (data.contacts?.telegramUsername || "my_life_di").replace(/^@/, "");
  const toast = document.getElementById("tg-toast");
  const copyBtn = document.getElementById("tg-copy-btn");
  const fallbackLink = document.getElementById("tg-fallback-link");
  const closeBtn = document.getElementById("tg-toast-close");

  if (copyBtn) copyBtn.textContent = `Скопировать @${username}`;
  if (closeBtn && !closeBtn.dataset.bound) {
    closeBtn.dataset.bound = "1";
    closeBtn.addEventListener("click", () => {
      if (toast) toast.hidden = true;
    });
  }
  if (copyBtn && !copyBtn.dataset.bound) {
    copyBtn.dataset.bound = "1";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(`@${username}`);
        copyBtn.textContent = "Ник скопирован!";
        setTimeout(() => {
          copyBtn.textContent = `Скопировать @${username}`;
        }, 2000);
      } catch {
        copyBtn.textContent = `@${username}`;
      }
    });
  }

  if (document.body.dataset.tgBound) return;
  document.body.dataset.tgBound = "1";

  document.addEventListener("click", (e) => {
    const link = e.target.closest('a[href^="https://t.me/"]');
    if (!link) return;

    const isMobile =
      window.innerWidth <= 900 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (!isMobile) return;

    e.preventDefault();
    const url = new URL(link.href);
    const domain = url.pathname.replace(/^\/+/, "").split("/")[0] || username;
    const text = url.searchParams.get("text") || "";
    const deepLink = `tg://resolve?domain=${encodeURIComponent(domain)}${
      text ? `&text=${encodeURIComponent(text)}` : ""
    }`;

    if (fallbackLink) fallbackLink.href = link.href;
    window.location.href = deepLink;

    setTimeout(() => {
      if (!document.hidden && toast) {
        toast.hidden = false;
      }
    }, 1700);
  });
}

/* Seasonal Canvas Effects */
let seasonRaf = null;

function startSeasonEffect(effectName) {
  const canvas = document.getElementById("season-canvas");
  if (!canvas) return;
  if (seasonRaf) {
    cancelAnimationFrame(seasonRaf);
    seasonRaf = null;
  }

  if (!effectName || effectName === "none") {
    canvas.hidden = true;
    return;
  }

  canvas.hidden = false;
  const ctx = canvas.getContext("2d");
  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  };
  resize();
  window.addEventListener("resize", resize);

  const count = effectName === "confetti" ? 45 : 32;
  const colors =
    effectName === "confetti"
      ? ["#e4cc90", "#f0e6d2", "#a68a63", "#7d9be0"]
      : effectName === "petals"
      ? ["rgba(244, 194, 210, 0.72)", "rgba(255, 226, 234, 0.65)"]
      : effectName === "glow"
      ? ["rgba(228, 204, 144, 0.45)", "rgba(255, 232, 175, 0.32)"]
      : ["rgba(255, 255, 255, 0.75)", "rgba(240, 230, 210, 0.6)"];

  const particles = Array.from({ length: count }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    r: effectName === "glow" ? 2 + Math.random() * 4 : 2 + Math.random() * 3.5,
    vx: (Math.random() - 0.5) * 0.8,
    vy: effectName === "glow" ? -(0.2 + Math.random() * 0.5) : 0.6 + Math.random() * 1.4,
    rot: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 0.05,
    color: colors[Math.floor(Math.random() * colors.length)]
  }));

  let frames = 0;
  const tick = () => {
    frames++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    particles.forEach((p) => {
      p.x += p.vx + Math.sin(frames * 0.02 + p.y * 0.01) * 0.25;
      p.y += p.vy;
      p.rot += p.vRot;

      if (p.y > canvas.height + 16) {
        p.y = -12;
        p.x = Math.random() * canvas.width;
      } else if (p.y < -16) {
        p.y = canvas.height + 12;
        p.x = Math.random() * canvas.width;
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (effectName === "confetti") {
        ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r);
      } else if (effectName === "petals") {
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * 1.6, p.r * 0.9, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    if (effectName === "confetti" && frames > 320) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.hidden = true;
      seasonRaf = null;
      return;
    }

    seasonRaf = requestAnimationFrame(tick);
  };

  seasonRaf = requestAnimationFrame(tick);
}

async function init() {
  try {
    appData = await loadData();
    applyThemeAndMeta(appData);
    renderPromoBanner(appData);
    renderDataFields(appData);
    renderCategories(appData);
    renderWorksFilters(appData);
    renderWorksGrid(appData);
    renderOrder(appData);
    renderAbout(appData);
    renderReviews(appData);
    renderContactsAndFooter(appData);
    bindLightbox();
    setupTelegramMobileIntercept(appData);
    startSeasonEffect(appData.season?.effect || "none");

    window.addEventListener("resize", () => {
      if (appData) renderWorksGrid(appData);
    });
  } catch (err) {
    console.error("Ошибка загрузки данных сайта:", err);
  }
}

document.addEventListener("DOMContentLoaded", init);
