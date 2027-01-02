(function () {
  "use strict";

  const REPO = "patient-systems/patient-adt";
  const LOCAL_MANIFEST_URL = "./release.json";
  const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
  const RELEASES_URL = `https://github.com/${REPO}/releases`;
  const SERVER_ASSET_NAMES = [
    "patient-adt-manual-server.zip",
    "patient-adt-server.exe",
    "patient-adt-seed.exe",
    "setup-server.ps1",
    "install-server-service.ps1",
    "uninstall-server-service.ps1",
  ];
  const SERVER_ASSET_DESCRIPTIONS = {
    "patient-adt-manual-server.zip": "حزمة أدوات التثبيت اليدوي والترقية السريعة للخادم (مضغوطة في ملف واحد لمسؤولي تقنية المعلومات).",
    "patient-adt-server.exe": "ملف تشغيل الخادم الرئيسي — للترقية السريعة دون إعادة تثبيت قاعدة البيانات.",
    "patient-adt-seed.exe": "أداة إنشاء البيانات الأساسية عند التثبيت اليدوي.",
    "setup-server.ps1": "سكريبت التثبيت الآلي عند إدارة قاعدة البيانات بشكل منفصل.",
    "install-server-service.ps1": "تسجيل الخادم كخدمة Windows وإضافة قواعد الجدار الناري.",
    "uninstall-server-service.ps1": "إزالة خدمة Windows وقواعد الجدار الناري دون حذف البيانات.",
  };

  const statusEl = document.getElementById("release-status");
  const heroMetaEl = document.getElementById("hero-release-note");
  const heroDownloadBtn = document.getElementById("hero-download-btn");
  const downloadStartedEl = document.getElementById("download-started-note");
  const clientBtn = document.getElementById("client-download-btn");
  const clientAlt = document.getElementById("client-alt-link");
  const clientMeta = document.getElementById("client-meta");
  const serverBtn = document.getElementById("server-download-btn");
  const serverMeta = document.getElementById("server-meta");
  const checksumLink = document.getElementById("checksum-link");
  const releasePageLink = document.getElementById("release-page-link");
  const serverFilesList = document.getElementById("server-files-list");
  const previewServerVersion = document.getElementById("preview-server-version");
  const previewStatusVersion = document.getElementById("preview-status-version");

  function bindDownloadFeedback() {
    const triggers = document.querySelectorAll("[data-direct-download]");
    triggers.forEach((el) => {
      el.addEventListener("click", () => {
        const targetId = el.getAttribute("data-feedback-target") || "download-started-note";
        const box = document.getElementById(targetId) || downloadStartedEl;
        if (!box) return;
        const label = el.getAttribute("data-direct-download") || "البرنامج";
        box.textContent = label.includes("الحزمة الكاملة") ? `بدأ تحميل ${label} — بعد اكتماله فك الضغط وشغّل مثبّت الخادم على الجهاز الرئيسي ثم مثبّت التطبيق على أجهزة الاستقبال. إن ظهرت رسالة حماية Windows، اضغط «More info» ثم «Run anyway».` : `بدأ تحميل ${label} — بعد اكتماله افتحه لبدء التثبيت. إن ظهرت رسالة حماية Windows، اضغط «More info» ثم «Run anyway».`;
        box.hidden = false;
      });
    });
  }

  function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(1)} MB`;
    return `${Math.round(bytes / 1024)} KB`;
  }

  function createBdi(text) {
    const bdi = document.createElement("bdi");
    bdi.dir = "ltr";
    bdi.textContent = text;
    return bdi;
  }

  function setButtonLabel(button, label, sizeLabel) {
    button.textContent = "";
    if (!sizeLabel) {
      button.textContent = label;
      return;
    }
    button.append(
      document.createTextNode(`${label} (`),
      createBdi(sizeLabel),
      document.createTextNode(")"),
    );
  }

  function setMetaLine(element, tag, sizeLabel, suffix) {
    element.textContent = "";
    let hasPrev = false;
    const addSep = () => {
      if (hasPrev) element.append(document.createTextNode(" · "));
      hasPrev = true;
    };
    if (tag) {
      addSep();
      element.append(document.createTextNode("الإصدار "), createBdi(tag));
    }
    addSep();
    element.append(createBdi("Windows 10/11"));
    if (sizeLabel) {
      addSep();
      element.append(createBdi(sizeLabel));
    }
    if (suffix) {
      addSep();
      element.append(document.createTextNode(suffix));
    }
  }

  function findAsset(assets, predicate) {
    return assets.find((a) => a && typeof a.name === "string" && predicate(a.name));
  }

  function normalizeGitHubApiRelease(release) {
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const toEntry = (asset) =>
      asset
        ? {
            name: asset.name,
            size: Number(asset.size) || 0,
            url: asset.browser_download_url,
          }
        : null;

    const msi = findAsset(assets, (n) => /\.msi$/i.test(n));
    const exeInstaller = findAsset(assets, (n) => /^patient-adt_.*setup\.exe$/i.test(n));
    const primaryClient = exeInstaller || msi;
    const altClient = exeInstaller && msi ? msi : null;
    const serverSetup = findAsset(assets, (n) => /^patient-adt-server-setup\.exe$/i.test(n));
    const bundleZip = findAsset(assets, (n) => /^patient-adt-.*windows-bundle\.zip$/i.test(n));
    const manualServer = findAsset(assets, (n) => n.toLowerCase() === "patient-adt-manual-server.zip");
    const checksums = findAsset(assets, (n) => /SHA256SUMS\.txt$/i.test(n));
    const serverFiles = SERVER_ASSET_NAMES.map((target) =>
      toEntry(findAsset(assets, (n) => n.toLowerCase() === target)),
    ).filter(Boolean);

    return {
      tag_name: typeof release.tag_name === "string" ? release.tag_name : "",
      html_url: typeof release.html_url === "string" ? release.html_url : "",
      published_at: typeof release.published_at === "string" ? release.published_at : "",
      bundle: toEntry(bundleZip),
      manual_server: toEntry(manualServer),
      client: toEntry(primaryClient),
      client_alt: toEntry(altClient),
      server: toEntry(serverSetup),
      checksums: toEntry(checksums),
      server_files: serverFiles,
    };
  }

  function renderRelease(manifest) {
    const tag = manifest && typeof manifest.tag_name === "string" ? manifest.tag_name : "";
    if (!tag && !manifest?.client && !manifest?.server) return;

    if (previewServerVersion && tag) {
      previewServerVersion.textContent = tag;
    }
    if (previewStatusVersion && tag) {
      previewStatusVersion.textContent = tag;
    }

    if (releasePageLink && manifest.html_url) {
      releasePageLink.href = manifest.html_url;
    }

    const hasBundle = Boolean(manifest.bundle && manifest.bundle.url);
    if (hasBundle) {
      const bundleSize = formatSize(manifest.bundle.size);
      if (heroDownloadBtn) {
        heroDownloadBtn.href = manifest.bundle.url;
        heroDownloadBtn.textContent = "تحميل الحزمة الكاملة (الخادم + الاستقبال)";
        heroDownloadBtn.setAttribute("data-direct-download", "الحزمة الكاملة (الخادم + الاستقبال)");
      }
      if (heroMetaEl) setMetaLine(heroMetaEl, tag, bundleSize, "ملف مضغوط واحد · يعمل دون إنترنت");
    }

    if (manifest.client && manifest.client.url) {
      const sizeLabel = formatSize(manifest.client.size);
      if (!hasBundle && heroDownloadBtn) heroDownloadBtn.href = manifest.client.url;
      if (clientBtn) {
        clientBtn.href = manifest.client.url;
        setButtonLabel(clientBtn, hasBundle ? "تحميل تطبيق الاستقبال فقط" : "تحميل تطبيق الاستقبال", sizeLabel);
      }
      if (clientMeta) setMetaLine(clientMeta, tag, sizeLabel, "");
      if (!hasBundle && heroMetaEl) setMetaLine(heroMetaEl, tag, sizeLabel, "يعمل دون إنترنت");
    }

    if (manifest.client_alt && manifest.client_alt.url && clientAlt) {
      clientAlt.href = manifest.client_alt.url;
      setButtonLabel(clientAlt, "نسخة بديلة", formatSize(manifest.client_alt.size));
      clientAlt.hidden = false;
    }

    if (tag && statusEl) {
      statusEl.textContent = "";
      statusEl.append(
        document.createTextNode("حمّل الحزمة المضغوطة الكاملة (الإصدار "),
        createBdi(tag),
        document.createTextNode(") أو اختر الملف المنفصل المناسب لجهازك."),
      );
    }

    if (manifest.server && manifest.server.url) {
      const sizeLabel = formatSize(manifest.server.size);
      if (serverBtn) {
        serverBtn.href = manifest.server.url;
        setButtonLabel(serverBtn, hasBundle ? "تحميل الخادم فقط" : "تحميل الخادم المركزي", sizeLabel);
      }
      if (serverMeta) setMetaLine(serverMeta, tag, sizeLabel, "");
    } else if (serverBtn) {
      serverBtn.href = manifest.html_url || RELEASES_URL;
    }

    const serverFiles = Array.isArray(manifest.server_files) ? manifest.server_files : [];
    if (serverFilesList && serverFiles.length > 0) {
      serverFilesList.innerHTML = "";
      for (const asset of serverFiles) {
        if (!asset || !asset.url || !asset.name) continue;
        const li = document.createElement("li");
        li.className = "asset-row";

        const desc = document.createElement("span");
        desc.className = "asset-desc";
        desc.textContent = SERVER_ASSET_DESCRIPTIONS[asset.name.toLowerCase()] || "";

        const a = document.createElement("a");
        a.className = "asset-link";
        a.href = asset.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.dir = "ltr";
        const sz = formatSize(asset.size);
        a.textContent = sz ? `${asset.name} (${sz})` : asset.name;

        li.append(desc, a);
        serverFilesList.appendChild(li);
      }
      serverFilesList.hidden = false;
    }

    if (manifest.checksums && manifest.checksums.url && checksumLink) {
      checksumLink.href = manifest.checksums.url;
      checksumLink.hidden = false;
    }
  }

  async function hydrateLatestRelease() {
    // Prefer same-origin ./release.json synced by release.yml (zero GitHub API rate-limit risk).
    try {
      const localRes = await fetch(LOCAL_MANIFEST_URL, { cache: "no-cache" });
      if (localRes.ok) {
        const localManifest = await localRes.json();
        renderRelease(localManifest);
        return;
      }
    } catch {
      // Fall through to GitHub API.
    }

    try {
      const res = await fetch(API_URL, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!res.ok) return;
      const release = await res.json();
      renderRelease(normalizeGitHubApiRelease(release));
    } catch {
      // Quietly keep the safe static direct-download fallback URLs baked into index.html.
    }
  }


  function initPreviewTabs() {
    const previewEl = document.querySelector(".app-preview");
    const tablist = document.querySelector(".preview-tabs");
    const indicator = document.querySelector(".preview-tab-indicator");
    const progressEl = document.querySelector(".preview-tab-progress");
    const tabs = Array.from(document.querySelectorAll("[data-preview-tab]"));
    if (!previewEl || tabs.length === 0) return;

    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let currentIndex = Math.max(0, tabs.findIndex((t) => t.classList.contains("active")));
    let isManual = reduceMotion;
    let isHovered = false;
    let isFocused = false;
    let isVisible = true;

    function syncCycleState() {
      previewEl.classList.toggle("is-manual", isManual);
      previewEl.classList.toggle("is-cycling", !isManual);
      previewEl.classList.toggle("is-paused", !isManual && (isHovered || isFocused || !isVisible));
    }

    function restartProgress() {
      if (!progressEl || isManual) return;
      previewEl.classList.remove("is-cycling");
      void progressEl.offsetWidth;
      previewEl.classList.add("is-cycling");
      syncCycleState();
    }

    function stopAutoCycle() {
      if (isManual) return;
      isManual = true;
      syncCycleState();
    }

    function moveIndicator(activeTab) {
      if (!tablist || !indicator) return;
      const listRect = tablist.getBoundingClientRect();
      const tabRect = activeTab.getBoundingClientRect();
      // Compute logical inline-start offset in RTL (distance from right edge of tablist).
      const inlineStartOffset = listRect.right - tabRect.right;
      indicator.style.inlineSize = `${tabRect.width}px`;
      indicator.style.transform = `translateX(${-inlineStartOffset}px)`;
    }

    function activate(targetTab, focusTab, fromAuto) {
      if (!fromAuto) stopAutoCycle();
      currentIndex = tabs.indexOf(targetTab);
      for (const tab of tabs) {
        const isActive = tab === targetTab;
        const panelId = tab.getAttribute("aria-controls");
        const panel = panelId ? document.getElementById(panelId) : null;
        tab.setAttribute("aria-selected", isActive ? "true" : "false");
        tab.classList.toggle("active", isActive);
        tab.tabIndex = isActive ? 0 : -1;
        if (panel) {
          panel.hidden = !isActive;
          if (isActive) {
            // Restart entrance animation cleanly on every switch.
            panel.style.animation = "none";
            void panel.offsetWidth;
            panel.style.animation = "";
          }
        }
      }
      moveIndicator(targetTab);
      if (fromAuto) restartProgress();
      if (focusTab) targetTab.focus();
    }

    const initialTab = tabs[currentIndex];
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => moveIndicator(initialTab));
    }
    requestAnimationFrame(() => moveIndicator(initialTab));
    window.addEventListener("resize", () => moveIndicator(tabs[currentIndex]));

    // Advance automatically when the active progress bar finishes sweeping.
    if (progressEl) {
      progressEl.addEventListener("animationend", (event) => {
        if (event.animationName !== "previewProgress" || isManual) return;
        const nextIndex = (currentIndex + 1) % tabs.length;
        activate(tabs[nextIndex], false, true);
      });
    }

    // Pause while the user hovers over or focuses inside the preview window.
    previewEl.addEventListener("mouseenter", () => {
      isHovered = true;
      syncCycleState();
    });
    previewEl.addEventListener("mouseleave", () => {
      isHovered = false;
      syncCycleState();
    });
    previewEl.addEventListener("focusin", () => {
      isFocused = true;
      syncCycleState();
    });
    previewEl.addEventListener("focusout", (event) => {
      if (!previewEl.contains(event.relatedTarget)) {
        isFocused = false;
        syncCycleState();
      }
    });

    // Pause when scrolled out of view so it never cycles off-screen.
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          isVisible = entries.some((entry) => entry.isIntersecting);
          syncCycleState();
        },
        { threshold: 0.25 },
      );
      observer.observe(previewEl);
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => activate(tab, false, false));
      tab.addEventListener("keydown", (event) => {
        // RTL keyboard convention: ArrowLeft advances forward, ArrowRight goes back.
        let nextIndex = -1;
        if (event.key === "ArrowLeft") {
          nextIndex = (index + 1) % tabs.length;
        } else if (event.key === "ArrowRight") {
          nextIndex = (index - 1 + tabs.length) % tabs.length;
        } else if (event.key === "Home") {
          nextIndex = 0;
        } else if (event.key === "End") {
          nextIndex = tabs.length - 1;
        }
        if (nextIndex >= 0) {
          event.preventDefault();
          activate(tabs[nextIndex], true, false);
        }
      });
    });

    // Real interactive filter & search inside Tab 1 (sample records only).
    const searchInput = document.getElementById("preview-search-input");
    const filterButtons = Array.from(document.querySelectorAll("[data-preview-filter]"));
    const tableBody = document.getElementById("preview-table-body");
    const emptyRow = document.getElementById("preview-empty-row");
    const dataRows = tableBody
      ? Array.from(tableBody.querySelectorAll("tr[data-status]"))
      : [];
    let activeFilter = "all";

    function applyPreviewFilter() {
      const query = searchInput ? searchInput.value.trim().toLowerCase() : "";
      let visibleCount = 0;
      for (const row of dataRows) {
        const matchesStatus = activeFilter === "all" || row.dataset.status === activeFilter;
        const matchesQuery = !query || (row.textContent || "").toLowerCase().includes(query);
        const show = matchesStatus && matchesQuery;
        row.hidden = !show;
        if (show) visibleCount += 1;
      }
      if (emptyRow) emptyRow.hidden = visibleCount > 0;
    }

    filterButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        stopAutoCycle();
        activeFilter = btn.dataset.previewFilter || "all";
        for (const other of filterButtons) {
          const isCurrent = other === btn;
          other.classList.toggle("active", isCurrent);
          other.setAttribute("aria-pressed", isCurrent ? "true" : "false");
        }
        applyPreviewFilter();
      });
    });

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        stopAutoCycle();
        applyPreviewFilter();
      });
    }

    syncCycleState();
  }

  bindDownloadFeedback();
  initPreviewTabs();
  hydrateLatestRelease();
})();
