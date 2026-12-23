(() => {
  const STORAGE_KEY = "r1_gacha_shop_state_v1";
  const INITIAL_BALANCE = 10000;
  const DAILY_BONUS = 5000;
  const CRANK_STEPS = 4;

  const MACHINES = window.GACHA_MACHINES || [];
  const ALL_ITEMS_COUNT = MACHINES.reduce((sum, m) => sum + m.items.length, 0);

  let state = {
    balance: INITIAL_BALANCE,
    lastDailyBonusDate: null,
    owned: {},
    totalPulls: 0,
    muted: false,
    machineIdx: 0
  };

  let currentView = "shop";
  let dexMachineIdx = 0;
  let crankCount = 0;
  let crankAngle = 0;
  let isDropping = false;
  let lastPull = null;
  let activeModal = null;
  let activeModalItem = null;
  let toastTimer = null;
  let audioCtx = null;

  function getKstDateString(now = new Date()) {
    const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    return kst.toISOString().slice(0, 10);
  }

  function encodeBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  }

  function decodeBase64(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  async function loadState() {
    try {
      let raw = null;
      if (window.creationStorage && window.creationStorage.plain) {
        const b64 = await window.creationStorage.plain.getItem(STORAGE_KEY);
        if (b64) raw = decodeBase64(b64);
      }
      if (!raw) raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.balance === "number") state.balance = parsed.balance;
        if (typeof parsed.lastDailyBonusDate === "string" || parsed.lastDailyBonusDate === null) {
          state.lastDailyBonusDate = parsed.lastDailyBonusDate;
        }
        if (parsed.owned && typeof parsed.owned === "object") state.owned = parsed.owned;
        if (typeof parsed.totalPulls === "number") state.totalPulls = parsed.totalPulls;
        if (typeof parsed.muted === "boolean") state.muted = parsed.muted;
        if (typeof parsed.machineIdx === "number" && parsed.machineIdx >= 0 && parsed.machineIdx < MACHINES.length) {
          state.machineIdx = parsed.machineIdx;
        }
      }
    } catch (e) {
      console.warn("loadState error:", e);
    }
  }

  async function saveState() {
    const json = JSON.stringify(state);
    try { localStorage.setItem(STORAGE_KEY, json); } catch (e) { console.warn(e); }
    try {
      if (window.creationStorage && window.creationStorage.plain) {
        await window.creationStorage.plain.setItem(STORAGE_KEY, encodeBase64(json));
      }
    } catch (e) { console.warn(e); }
  }

  function ensureAudio() {
    if (state.muted) return null;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === "suspended") audioCtx.resume();
      return audioCtx;
    } catch { return null; }
  }

  function playTone(freq, dur, type = "triangle", vol = 0.08, delay = 0) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  function sfxClick() { playTone(520, 0.045, "square", 0.04); }
  function sfxCrank(step) {
    const base = 240 + step * 55;
    playTone(base, 0.055, "sawtooth", 0.06, 0);
    playTone(base + 110, 0.04, "square", 0.04, 0.045);
  }
  function sfxDrop() {
    playTone(300, 0.08, "sine", 0.09, 0);
    playTone(190, 0.12, "sine", 0.08, 0.08);
  }
  function sfxReveal(rarity) {
    if (rarity === "SSR") {
      [523, 659, 784, 1047].forEach((f, i) => playTone(f, 0.14, "triangle", 0.09, i * 0.07));
    } else if (rarity === "SR") {
      [440, 554, 659, 880].forEach((f, i) => playTone(f, 0.11, "triangle", 0.08, i * 0.06));
    } else if (rarity === "R") {
      [440, 587, 740].forEach((f, i) => playTone(f, 0.09, "triangle", 0.07, i * 0.06));
    } else {
      playTone(440, 0.08, "triangle", 0.06, 0);
      playTone(554, 0.1, "triangle", 0.06, 0.07);
    }
  }
  function sfxCoin() {
    playTone(988, 0.06, "sine", 0.07, 0);
    playTone(1319, 0.12, "sine", 0.07, 0.06);
  }

  function fmtYen(n) { return "¥" + Number(n).toLocaleString("en-US"); }

  function showToast(msg, ms = 1700) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), ms);
  }

  function getMachineOwnedCount(machine) {
    return machine.items.filter(it => (state.owned[it.id] || 0) > 0).length;
  }

  function getTotalOwnedUnique() {
    let cnt = 0;
    for (const m of MACHINES) cnt += getMachineOwnedCount(m);
    return cnt;
  }

  function rollItem(machine) {
    const totalWeight = machine.items.reduce((s, it) => s + it.rate, 0);
    let r = Math.random() * totalWeight;
    for (const it of machine.items) {
      r -= it.rate;
      if (r <= 0) return it;
    }
    return machine.items[machine.items.length - 1];
  }

  function canClaimDaily(now = new Date()) {
    return state.lastDailyBonusDate !== getKstDateString(now);
  }

  function claimDailyBonus(now = new Date()) {
    const today = getKstDateString(now);
    if (state.lastDailyBonusDate === today) {
      showToast("오늘 일일 보너스는 이미 받았어요!");
      return false;
    }
    state.balance += DAILY_BONUS;
    state.lastDailyBonusDate = today;
    sfxCoin();
    saveState();
    renderTopBar();
    showToast("일일 보너스 +¥5,000 지급! (KST)");
    return true;
  }

  function setView(name) {
    currentView = name;
    document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
    document.getElementById("view-" + name).classList.add("active");
    if (name === "shop") renderShop();
    if (name === "dex") renderDex();
  }

  function renderTopBar() {
    document.getElementById("balance-display").textContent = fmtYen(state.balance);
    const dailyBtn = document.getElementById("btn-daily");
    if (canClaimDaily()) {
      dailyBtn.textContent = "+5천";
      dailyBtn.classList.remove("claimed");
    } else {
      dailyBtn.textContent = "출석✓";
      dailyBtn.classList.add("claimed");
    }
    document.getElementById("btn-mute").textContent = state.muted ? "🔇" : "🔊";
  }

  function renderShop() {
    const m = MACHINES[state.machineIdx];
    document.documentElement.style.setProperty("--accent", m.accent);
    document.getElementById("shop-index").textContent = (state.machineIdx + 1) + "/" + MACHINES.length;
    document.getElementById("shop-theme").textContent = m.themeKo;
    const img = document.getElementById("shop-main-img");
    img.src = m.mainImg;
    img.alt = m.nameKo;
    document.getElementById("shop-price-tag").textContent = fmtYen(m.price);
    document.getElementById("shop-coll-tag").textContent = getMachineOwnedCount(m) + "/" + m.items.length;
    document.getElementById("shop-name-ko").textContent = m.nameKo;
    document.getElementById("shop-name-ja").textContent = m.nameJa;
    document.getElementById("btn-pull-start").textContent = "돌리기 " + fmtYen(m.price);
  }

  function moveMachine(delta) {
    state.machineIdx = (state.machineIdx + delta + MACHINES.length) % MACHINES.length;
    sfxClick();
    saveState();
    renderShop();
  }

  function startPullMode() {
    const m = MACHINES[state.machineIdx];
    if (state.balance < m.price) {
      showToast("잔액 부족! (" + fmtYen(m.price) + " 필요)");
      return;
    }
    crankCount = 0;
    crankAngle = 0;
    isDropping = false;
    document.getElementById("pull-machine-label").textContent = m.themeKo + " · " + fmtYen(m.price);
    document.getElementById("crank-hint").textContent = "휠을 굴리거나 핸들을 탭!";
    document.getElementById("tray-text").textContent = "4번 드르륵 돌리면 캡슐 낙하!";
    document.getElementById("tray-text").classList.remove("hidden");
    document.getElementById("capsule-anim").classList.add("hidden");
    updateCrankVisual();
    setView("pull");
  }

  function updateCrankVisual() {
    document.getElementById("gacha-handle").style.transform = "rotate(" + crankAngle + "deg)";
    const dots = document.querySelectorAll("#crank-dots .dot");
    dots.forEach((d, idx) => d.classList.toggle("on", idx < crankCount));
  }

  function turnHandle() {
    if (currentView !== "pull" || isDropping) return;
    const m = MACHINES[state.machineIdx];
    if (state.balance < m.price) {
      showToast("잔액이 부족해요!");
      setView("shop");
      return;
    }
    crankCount += 1;
    crankAngle += 90;
    sfxCrank(crankCount);
    updateCrankVisual();

    if (crankCount < CRANK_STEPS) {
      document.getElementById("crank-hint").textContent = "드르륵! (" + crankCount + "/" + CRANK_STEPS + ")";
      return;
    }

    isDropping = true;
    state.balance -= m.price;
    state.totalPulls += 1;
    const item = rollItem(m);
    const prevCount = state.owned[item.id] || 0;
    const isDup = prevCount > 0;
    state.owned[item.id] = prevCount + 1;
    lastPull = { machine: m, item, isDup, sold: false };
    saveState();
    renderTopBar();

    document.getElementById("crank-hint").textContent = "달그락! 캡슐이 떨어졌어요!";
    document.getElementById("tray-text").classList.add("hidden");
    const cap = document.getElementById("capsule-anim");
    const capColor = m.capsuleColors[Math.floor(Math.random() * m.capsuleColors.length)];
    cap.style.setProperty("--cap-color", capColor);
    cap.classList.remove("hidden");
    sfxDrop();

    setTimeout(() => { showResult(); }, 520);
  }

  function showResult() {
    if (!lastPull) return;
    const { machine, item, isDup } = lastPull;
    const ownCnt = state.owned[item.id] || 1;
    const sellPrice = Math.floor(machine.price / 2);

    const rarEl = document.getElementById("res-rarity");
    rarEl.textContent = item.rarity;
    rarEl.className = "rarity-badge rarity-" + item.rarity;

    const statusEl = document.getElementById("res-status");
    statusEl.textContent = isDup ? "중복!" : "NEW!";
    statusEl.className = "status-badge " + (isDup ? "dup" : "new");

    document.getElementById("res-rate").textContent = item.rate + "%";
    const resImg = document.getElementById("res-img");
    resImg.src = item.img;
    resImg.alt = item.nameKo;
    document.getElementById("res-name-ko").textContent = item.nameKo;
    document.getElementById("res-sub").textContent = item.nameJa + " · 보유 x" + ownCnt;

    const newAct = document.getElementById("res-actions-new");
    const dupAct = document.getElementById("res-actions-dup");
    if (isDup) {
      newAct.classList.add("hidden");
      dupAct.classList.remove("hidden");
      document.getElementById("btn-res-sell").textContent = "반값 판매 +" + fmtYen(sellPrice);
    } else {
      dupAct.classList.add("hidden");
      newAct.classList.remove("hidden");
    }

    sfxReveal(item.rarity);
    setView("result");
  }

  function sellLastPullDuplicate() {
    if (!lastPull || !lastPull.isDup || lastPull.sold) return;
    const { machine, item } = lastPull;
    if ((state.owned[item.id] || 0) < 2) return;
    const refund = Math.floor(machine.price / 2);
    state.owned[item.id] -= 1;
    state.balance += refund;
    lastPull.sold = true;
    sfxCoin();
    saveState();
    renderTopBar();
    showToast("중복 판매 완료! +" + fmtYen(refund));
    document.getElementById("res-sub").textContent = item.nameJa + " · 보유 x" + state.owned[item.id];
    document.getElementById("res-actions-dup").classList.add("hidden");
    document.getElementById("res-actions-new").classList.remove("hidden");
  }

  function openDex() {
    dexMachineIdx = state.machineIdx;
    closeModals();
    setView("dex");
  }

  function renderDex() {
    const totalOwned = getTotalOwnedUnique();
    const pct = Math.round((totalOwned / ALL_ITEMS_COUNT) * 100);
    document.getElementById("dex-total").textContent = totalOwned + "/" + ALL_ITEMS_COUNT + " (" + pct + "%)";

    const m = MACHINES[dexMachineIdx];
    document.getElementById("dex-m-title").textContent = (dexMachineIdx + 1) + ". " + m.themeKo;
    document.getElementById("dex-m-count").textContent = getMachineOwnedCount(m) + "/" + m.items.length;

    const grid = document.getElementById("dex-grid");
    grid.className = "dex-grid" + (m.items.length <= 4 ? " cols-2" : "");
    grid.innerHTML = "";

    for (const it of m.items) {
      const qty = state.owned[it.id] || 0;
      const owned = qty > 0;
      const card = document.createElement("button");
      card.type = "button";
      card.className = "dex-card" + (owned ? "" : " locked");
      card.innerHTML =
        "<div class=\"dex-card-head\">" +
          "<span class=\"dex-rar rarity-" + it.rarity + "\">" + it.rarity + "</span>" +
          (owned ? "<span class=\"dex-qty\">x" + qty + "</span>" : "<span class=\"dex-qty dex-qty-empty\" aria-hidden=\"true\"></span>") +
        "</div>" +
        "<div class=\"dex-card-img-wrap\">" +
          "<img class=\"dex-card-img\" src=\"" + it.img + "\" alt=\"" + (owned ? it.nameKo : "미획득") + "\">" +
          (owned ? "" : "<span class=\"dex-lock-mark\">?</span>") +
        "</div>" +
        "<div class=\"dex-card-name\">" + (owned ? it.nameKo : "???") + "</div>";
      if (owned) {
        card.addEventListener("click", () => openItemModal(m, it));
      } else {
        card.addEventListener("click", () => showToast("아직 뽑지 못한 가챠예요!"));
      }
      grid.appendChild(card);
    }
  }

  function moveDexMachine(delta) {
    dexMachineIdx = (dexMachineIdx + delta + MACHINES.length) % MACHINES.length;
    sfxClick();
    renderDex();
  }

  function openItemModal(machine, item) {
    activeModal = "item";
    activeModalItem = { machine, item };
    const qty = state.owned[item.id] || 0;
    const sellPrice = Math.floor(machine.price / 2);

    const rarEl = document.getElementById("item-modal-rarity");
    rarEl.textContent = item.rarity;
    rarEl.className = "rarity-badge rarity-" + item.rarity;
    document.getElementById("item-modal-own").textContent = "보유 x" + qty;
    document.getElementById("item-modal-img").src = item.img;
    document.getElementById("item-modal-img").alt = item.nameKo;
    document.getElementById("item-modal-ko").textContent = item.nameKo;
    document.getElementById("item-modal-ja").textContent = item.nameJa;
    document.getElementById("item-modal-rate").textContent = machine.themeKo + " · 배출률 " + item.rate + "%";

    const sellBtn = document.getElementById("btn-item-sell");
    if (qty >= 2) {
      sellBtn.textContent = "중복 1개 반값 판매 +" + fmtYen(sellPrice);
      sellBtn.classList.remove("hidden");
    } else {
      sellBtn.classList.add("hidden");
    }

    document.getElementById("modal-item").classList.remove("hidden");
  }

  function sellDexDuplicate() {
    if (!activeModalItem) return;
    const { machine, item } = activeModalItem;
    const qty = state.owned[item.id] || 0;
    if (qty < 2) return;
    const refund = Math.floor(machine.price / 2);
    state.owned[item.id] = qty - 1;
    state.balance += refund;
    sfxCoin();
    saveState();
    renderTopBar();
    renderDex();
    openItemModal(machine, item);
    showToast("중복 1개 판매! +" + fmtYen(refund));
  }

  function openOddsModal() {
    const m = MACHINES[state.machineIdx];
    activeModal = "odds";
    document.getElementById("odds-title").textContent = m.themeKo + " 배출률";
    const list = document.getElementById("odds-list");
    list.innerHTML = "";
    let total = 0;
    for (const it of m.items) {
      total += it.rate;
      const row = document.createElement("div");
      row.className = "odds-row";
      row.innerHTML =
        "<span class=\"rarity-badge rarity-" + it.rarity + "\">" + it.rarity + "</span>" +
        "<span class=\"odds-name\">" + it.nameKo + "</span>" +
        "<span class=\"odds-pct\">" + it.rate.toFixed(1) + "%</span>";
      list.appendChild(row);
    }
    document.getElementById("odds-footer").textContent = "합계 " + total.toFixed(1) + "% · 1회 " + fmtYen(m.price);
    document.getElementById("modal-odds").classList.remove("hidden");
  }

  function closeModals() {
    activeModal = null;
    activeModalItem = null;
    document.getElementById("modal-odds").classList.add("hidden");
    document.getElementById("modal-item").classList.add("hidden");
  }

  function handleScroll(dir) {
    if (activeModal) return;
    if (currentView === "shop") moveMachine(dir);
    else if (currentView === "pull") turnHandle();
    else if (currentView === "dex") moveDexMachine(dir);
  }

  function handleSideClick() {
    if (activeModal) { closeModals(); return; }
    if (currentView === "shop") startPullMode();
    else if (currentView === "pull") turnHandle();
    else if (currentView === "result") {
      if (lastPull && lastPull.isDup && !lastPull.sold) sellLastPullDuplicate();
      else startPullMode();
    } else if (currentView === "dex") setView("shop");
  }

  function bindEvents() {
    document.getElementById("btn-daily").addEventListener("click", () => claimDailyBonus());
    document.getElementById("btn-dex").addEventListener("click", () => {
      if (currentView === "dex") setView("shop");
      else openDex();
    });
    document.getElementById("btn-mute").addEventListener("click", () => {
      state.muted = !state.muted;
      saveState();
      renderTopBar();
      showToast(state.muted ? "효과음 음소거" : "효과음 켜짐");
    });

    document.getElementById("btn-prev").addEventListener("click", () => moveMachine(-1));
    document.getElementById("btn-next").addEventListener("click", () => moveMachine(1));
    document.getElementById("btn-odds").addEventListener("click", openOddsModal);
    document.getElementById("btn-pull-start").addEventListener("click", startPullMode);

    document.getElementById("gacha-handle").addEventListener("click", turnHandle);
    document.getElementById("btn-pull-cancel").addEventListener("click", () => {
      if (!isDropping) setView("shop");
    });

    document.getElementById("btn-res-back").addEventListener("click", () => setView("shop"));
    document.getElementById("btn-res-again").addEventListener("click", startPullMode);
    document.getElementById("btn-res-sell").addEventListener("click", sellLastPullDuplicate);
    document.getElementById("btn-res-keep").addEventListener("click", () => {
      if (lastPull) lastPull.sold = true;
      showToast("중복 아이템을 보관했어요!");
      document.getElementById("res-actions-dup").classList.add("hidden");
      document.getElementById("res-actions-new").classList.remove("hidden");
    });

    document.getElementById("btn-dex-close").addEventListener("click", () => setView("shop"));
    document.getElementById("btn-dex-prev").addEventListener("click", () => moveDexMachine(-1));
    document.getElementById("btn-dex-next").addEventListener("click", () => moveDexMachine(1));

    document.getElementById("btn-odds-close").addEventListener("click", closeModals);
    document.getElementById("btn-item-close").addEventListener("click", closeModals);
    document.getElementById("btn-item-sell").addEventListener("click", sellDexDuplicate);

    window.addEventListener("scrollUp", () => handleScroll(-1));
    window.addEventListener("scrollDown", () => handleScroll(1));
    window.addEventListener("sideClick", () => handleSideClick());
    window.addEventListener("longPressStart", () => {
      if (activeModal) closeModals();
      else if (currentView !== "shop") setView("shop");
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp" || e.key === "ArrowLeft") handleScroll(-1);
      else if (e.key === "ArrowDown" || e.key === "ArrowRight") handleScroll(1);
      else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleSideClick();
      } else if (e.key === "Escape") {
        if (activeModal) closeModals();
        else if (currentView !== "shop") setView("shop");
      }
    });

    let wheelLock = false;
    window.addEventListener("wheel", (e) => {
      if (wheelLock || activeModal) return;
      wheelLock = true;
      handleScroll(e.deltaY > 0 ? 1 : -1);
      setTimeout(() => { wheelLock = false; }, 160);
    }, { passive: true });
  }

  window.__GACHA_APP__ = {
    getState: () => structuredClone(state),
    getKstDateString,
    claimDailyBonus,
    rollItem,
    machines: MACHINES,
    setMachineIdx: (i) => { state.machineIdx = i; renderShop(); }
  };

  async function init() {
    await loadState();
    bindEvents();
    renderTopBar();
    renderShop();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
