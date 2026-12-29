/* =========================================================
   煩惱回收站 - 響應式前端互動腳本
   功能：
   1. 電腦與手機響應式排版 + 自動計算背景圖(bedroom.png)地板線位置
   2. 垃圾桶預設靠牆放在木頭地板上（可於 app.py 微調位置）
   3. 輸入文字 → 畫圈圈逐步揉皺成球 → 自由拖曳投擲
   4. 沒丟中時，貓咪在空中攔截紙團並打進垃圾桶
   5. 長按可拖曳垃圾桶：
      - 鬆手若不在地板上，會因重力掉回地板並微彈落地
      - 拖曳期間貓咪會踢著紙團追逐；若把垃圾桶拉離地板，貓咪會跳起來灌籃！
      - 鬆手後留在原地，開始寫下一張紙條時貓咪才推回預設位置
   6. 貓咪可點擊（戳牠放大互動）也可拖曳（放手若在空中也會掉回地板），並有呼吸與待機動作
========================================================= */

// 1. 讀取由 Python (Flask) 傳進來的設定與圖片路徑
const appConfigEl = document.getElementById("app-config");
const APP_CONFIG = appConfigEl ? JSON.parse(appConfigEl.textContent) : {};
const GAME = {
    trash_scale: 1.5,
    cat_scale: 1.0,
    floor_from_bottom_ratio: 0.385,
    default_trash_x_percent: 48,
    desktop_trash_wall_offset_px: 78,
    mobile_trash_wall_offset_px: 34,
    trash_long_press_ms: 240,
    crumple_turns_required: 2.2,
    gravity: 0.0023,
    object_drop_gravity: 0.0032,
    max_throw_speed: 1.45,
    min_throw_speed: 0.16,
    air_drag: 0.996,
    cat_chase_speed: 245,
    cat_push_speed: 145,
    ...(APP_CONFIG.game || {}),
};

const CAT_LINES_CATALOG = Array.isArray(APP_CONFIG.catLines) ? APP_CONFIG.catLines : [];
const CAT_LINE_CATEGORIES = Array.isArray(APP_CONFIG.catLineCategories) ? APP_CONFIG.catLineCategories : [];
const CAT_LINE_GROUPS = APP_CONFIG.catLineGroups || {};
const CAT_LINES_MAP = new Map(CAT_LINES_CATALOG.map((item) => [item.id, item]));
let unlockedLines = { ...((APP_CONFIG.collection && APP_CONFIG.collection.unlocked) || {}) };
let recentNewLineIds = new Set();
let activeCodexCategory = "all";
let lastDiscoveredCategory = "all";
let codexToastTimer = null;
let codexResetConfirmTimer = null;
let codexResetArmed = false;

const CAT_SPRITES = APP_CONFIG.sprites || {
    front: "/static/picture/cat_front.png",
    eyeclose: "/static/picture/cat_eyeclose.png",
    handup: "/static/picture/Cat_handup.png",
    wow: "/static/picture/cat_wow.png",
};

// 預先載入四張貓咪圖片
Object.values(CAT_SPRITES).forEach((src) => {
    const img = new Image();
    img.src = src;
});

// 量測 bedroom.png 真實長寬比，用來精準算出不同螢幕上的「牆角地板線」
let bedroomAspectRatio = 1.5;
const bedroomProbe = new Image();
bedroomProbe.onload = () => {
    if (bedroomProbe.naturalWidth && bedroomProbe.naturalHeight) {
        bedroomAspectRatio = bedroomProbe.naturalWidth / bedroomProbe.naturalHeight;
        if (!trashHasMoved && !isDraggingTrash && !isTrashFalling) {
            const defPos = getDefaultTrashPosition();
            applyTrashPosition(defPos.x, defPos.y);
        }
    }
};
bedroomProbe.src = APP_CONFIG.bedroomUrl || "/static/picture/bedroom.png";

// 2. 取得畫面元素
const room = document.getElementById("room");
const trashArea = document.getElementById("trashArea");
const trashBin = document.getElementById("trashBin");
const trashHintBubble = document.getElementById("trashHintBubble");
const trashBubble = document.getElementById("trashBubble");
const trashSparkles = document.getElementById("trashSparkles");
const midairEffectLayer = document.getElementById("midairEffectLayer");

const totalThrownCountEl = document.getElementById("totalThrownCount");
const catAssistCountEl = document.getElementById("catAssistCount");

// 貓咪台詞圖鑑元素
const codexToggleBtn = document.getElementById("codexToggleBtn");
const codexBadgeCount = document.getElementById("codexBadgeCount");
const codexNewDot = document.getElementById("codexNewDot");
const codexToast = document.getElementById("codexToast");
const codexToastText = document.getElementById("codexToastText");
const codexModal = document.getElementById("codexModal");
const codexBackdrop = document.getElementById("codexBackdrop");
const codexCloseBtn = document.getElementById("codexCloseBtn");
const codexProgressText = document.getElementById("codexProgressText");
const codexProgressFill = document.getElementById("codexProgressFill");
const codexCategoryTabs = document.getElementById("codexCategoryTabs");
const codexList = document.getElementById("codexList");
const resetCodexBtn = document.getElementById("resetCodexBtn");

// 右上角設定面板元素
const settingsToggleBtn = document.getElementById("settingsToggleBtn");
const settingsPopover = document.getElementById("settingsPopover");
const trashHomeActionBar = document.getElementById("trashHomeActionBar");
const saveTrashHomeBtn = document.getElementById("saveTrashHomeBtn");
const resetTrashHomeBtn = document.getElementById("resetTrashHomeBtn");
const startTrashHomeBtn = document.getElementById("startTrashHomeBtn");
const resetStatsBtn = document.getElementById("resetStatsBtn");
const resetAllSettingsBtn = document.getElementById("resetAllSettingsBtn");
const trashSizeDownBtn = document.getElementById("trashSizeDownBtn");
const trashSizeUpBtn = document.getElementById("trashSizeUpBtn");
const trashScaleValueEl = document.getElementById("trashScaleValue");
const catSizeDownBtn = document.getElementById("catSizeDownBtn");
const catSizeUpBtn = document.getElementById("catSizeUpBtn");
const catScaleValueEl = document.getElementById("catScaleValue");

const deskPanel = document.getElementById("deskPanel");
const trashHomeConfirmBanner = document.getElementById("trashHomeConfirmBanner");
const confirmTrashHomeBannerBtn = document.getElementById("confirmTrashHomeBannerBtn");

const paperStage = document.getElementById("paperStage");
const writeArea = document.getElementById("writeArea");
const worryInput = document.getElementById("worryInput");
const doneWritingBtn = document.getElementById("doneWritingBtn");

const crumpleArea = document.getElementById("crumpleArea");
const paperNoteFrame = document.querySelector(".paper-note-frame");
const paperNote = document.getElementById("paperNote");
const paperText = document.getElementById("paperText");
const crumpleCanvas = document.getElementById("crumpleCanvas");
const crumpleCtx = crumpleCanvas.getContext("2d");
const crumpleProgressFill = document.getElementById("crumpleProgressFill");
const crumplePercent = document.getElementById("crumplePercent");

const paperBall = document.getElementById("paperBall");

const afterThrowArea = document.getElementById("afterThrowArea");
const resultText = document.getElementById("resultText");
const writeAgainBtn = document.getElementById("writeAgainBtn");

const catCharacter = document.getElementById("catCharacter");
const catSpriteWrap = document.getElementById("catSpriteWrap");
const catImage = document.getElementById("catImage");
const catHintBubble = document.getElementById("catHintBubble");
const catBubble = document.getElementById("catBubble");
const catHearts = document.getElementById("catHearts");

// 3. 遊戲狀態變數
let phase = "writing"; // "writing" | "crumpling" | "transition" | "ready" | "flying" | "cat_rescue" | "done"
let shouldReturnTrashOnNextNote = false;
let currentNoteNumber = 1;

// 揉紙狀態
let isCircling = false;
let lastAngle = null;
let totalAngle = 0;
let crumpleProgress = 0;
let trailPoints = [];
let creaseSeeds = [];

// 紙團與投擲狀態（座標皆相對於 .room）
let isDraggingBall = false;
let ballX = 0;
let ballY = 0;
let ballAngle = 0;
let ballScale = 1;
let pointerSamples = [];
let activeRafId = null;

// 垃圾桶位置、長按拖曳、自訂設定與重力掉落狀態
const INIT_SETTINGS = APP_CONFIG.settings || {};
let customTrashPos = {
    desktop: INIT_SETTINGS.custom_trash_pos?.desktop || null,
    mobile: INIT_SETTINGS.custom_trash_pos?.mobile || null,
};
let currentTrashScale = typeof INIT_SETTINGS.trash_scale === "number" ? INIT_SETTINGS.trash_scale : GAME.trash_scale;
let currentCatScale = typeof INIT_SETTINGS.cat_scale === "number" ? INIT_SETTINGS.cat_scale : GAME.cat_scale;
let hintsDismissed = {
    trash_drag: Boolean(INIT_SETTINGS.hints_dismissed?.trash_drag),
    cat_interact: Boolean(INIT_SETTINGS.hints_dismissed?.cat_interact),
};
let isSettingTrashHome = false;
let pendingTrashHomeReset = false;
let trashX = 0;
let trashY = 0;
let trashHasMoved = false;
let isDraggingTrash = false;
let isTrashFalling = false;
let trashFallRafId = null;
let trashHoldTimer = null;
let trashPressOrigin = { x: 0, y: 0 };
let trashDragOffset = { x: 0, y: 0 };
let trashMoveSpeed = 0;
let lastTrashMoveSample = { x: 0, y: 0, t: 0 };

// 貓咪掉進垃圾桶被關住的彩蛋狀態
let catInTrash = false;
let trashIsTipped = false;
let catEscapingTrash = false;
let trashPokeCount = 0;
let trashPokesNeeded = 4;
let trashBubbleTimer = null;
let trappedMumbleTimer = null;

// 貓咪位置、Q彈慣性拖曳與重力掉落狀態（catX, catY 為貓咪底部中心）
let catX = 0;
let catY = 0;
let catHasAppeared = false;
let catBusy = false;
let catPushingTrash = false;
let pushAbortRequested = false;
let catPointerDown = false;
let isDraggingCat = false;
let catPointerId = null;
let catPressOrigin = { x: 0, y: 0 };
let catDragOffset = { x: 0, y: 0 };
let catDragVx = 0;
let catDragVy = 0;
let catLastDragSample = { x: 0, y: 0, t: 0 };
let catSpringRafId = null;
let catSpringState = {
    tilt: 0,
    tiltVel: 0,
    stretchY: 1,
    stretchVel: 0,
    skewX: 0,
    skewVel: 0,
};
let isCatFalling = false;
let catFallRafId = null;
let catBubbleTimer = null;
let catResetExprTimer = null;
let catIdleTimer = null;

// =========================================================
// 地板判定與座標工具函式
// =========================================================

function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
}

function pickRandom(list) {
    return list[Math.floor(Math.random() * list.length)];
}

function getRoomRect() {
    return room.getBoundingClientRect();
}

function isMobileViewport() {
    return window.innerWidth <= 640;
}

/**
 * 依據背景圖 bedroom.png 的 background-size: cover; background-position: center bottom;
 * 精準計算目前視窗裡「牆面踢腳板與木頭地板交界線」的 Y 座標（像素）。
 */
function getFloorTopY() {
    const roomRect = getRoomRect();
    const roomRatio = roomRect.width / Math.max(1, roomRect.height);
    const renderedImgHeight =
        roomRatio >= bedroomAspectRatio
            ? roomRect.width / bedroomAspectRatio
            : roomRect.height;

    const floorHeightPx = renderedImgHeight * GAME.floor_from_bottom_ratio;
    return clamp(roomRect.height - floorHeightPx, roomRect.height * 0.34, roomRect.height * 0.72);
}

/**
 * 回傳目前地板的可站立 Y 範圍（物體底部中心 Y 需 >= minStandingY 才算站在地板上）
 */
function getFloorBounds() {
    const roomRect = getRoomRect();
    const floorTop = getFloorTopY();
    const minStandingY = clamp(floorTop + 16, 120, roomRect.height - 64);
    const maxStandingY = roomRect.height - 22;
    return {
        floorTop,
        minStandingY,
        maxStandingY,
    };
}

// 取得系統預設垃圾桶位置（忽略使用者自訂座標）
function getSystemDefaultTrashPosition() {
    const roomRect = getRoomRect();
    const floor = getFloorBounds();
    const wallOffset = isMobileViewport()
        ? GAME.mobile_trash_wall_offset_px
        : GAME.desktop_trash_wall_offset_px;

    return {
        x: roomRect.width * (GAME.default_trash_x_percent / 100),
        y: clamp(floor.floorTop + wallOffset, floor.minStandingY, roomRect.height - 56),
    };
}

// 取得垃圾桶預設位置：優先使用使用者透過按鈕存下來的初始位，否則靠牆放在地板上
function getDefaultTrashPosition() {
    const roomRect = getRoomRect();
    const floor = getFloorBounds();
    const mode = isMobileViewport() ? "mobile" : "desktop";
    const saved = customTrashPos[mode];

    if (saved && typeof saved.x_percent === "number" && typeof saved.y_percent === "number") {
        const binW = trashBin.offsetWidth || 135;
        return {
            x: clamp(roomRect.width * (saved.x_percent / 100), binW * 0.55, roomRect.width - binW * 0.55),
            y: clamp(roomRect.height * (saved.y_percent / 100), floor.minStandingY, floor.maxStandingY),
        };
    }

    return getSystemDefaultTrashPosition();
}

function applyTrashPosition(x, y) {
    trashX = x;
    trashY = y;
    trashArea.style.left = `${trashX}px`;
    trashArea.style.top = `${trashY}px`;
}

function getTrashInfoInRoom() {
    const binW = trashBin.offsetWidth || 96;
    const binH = trashBin.offsetHeight || 112;
    const left = trashX - binW / 2;
    const top = trashY - binH;
    return {
        left,
        right: left + binW,
        top,
        bottom: trashY,
        width: binW,
        height: binH,
        centerX: trashX,
        mouthY: top + binH * 0.22,
    };
}

function getCatIdlePosition() {
    const roomRect = getRoomRect();
    const defTrash = getDefaultTrashPosition();
    const floor = getFloorBounds();
    const isMobile = isMobileViewport();

    let idleX = isMobile ? roomRect.width * 0.80 : Math.min(roomRect.width * 0.72, defTrash.x + 210);
    const idleY = clamp(defTrash.y + 8, floor.minStandingY + 4, floor.maxStandingY - 12);

    const binW = trashBin.offsetWidth || 135;
    if (Math.hypot(idleX - trashX, idleY - trashY) < Math.max(125, binW * 0.88)) {
        const shift = Math.max(145, binW * 0.98);
        idleX =
            trashX > roomRect.width * 0.5
                ? Math.max(76, trashX - shift)
                : Math.min(roomRect.width - 76, trashX + shift);
    }

    return {
        x: clamp(idleX, 64, roomRect.width - 64),
        y: idleY,
    };
}

function setCatPosition(x, y, instant = false) {
    catX = x;
    catY = y;
    if (instant) {
        catCharacter.classList.add("no-transition");
        catCharacter.style.left = `${catX}px`;
        catCharacter.style.top = `${catY}px`;
        void catCharacter.offsetWidth;
        catCharacter.classList.remove("no-transition");
    } else {
        catCharacter.style.left = `${catX}px`;
        catCharacter.style.top = `${catY}px`;
    }
}

function setCatFramePosition(x, y) {
    catX = x;
    catY = y;
    catCharacter.style.left = `${catX}px`;
    catCharacter.style.top = `${catY}px`;
}

function setCatExpression(name, resetAfterMs = 0) {
    clearTimeout(catResetExprTimer);
    catImage.src = CAT_SPRITES[name] || CAT_SPRITES.front;
    if (resetAfterMs > 0) {
        catResetExprTimer = setTimeout(() => {
            if (!catBusy && !isDraggingCat) {
                catImage.src = CAT_SPRITES.front;
            }
        }, resetAfterMs);
    }
}

function syncHintBubbles() {
    if (trashHintBubble) {
        const shouldShowTrashHint =
            currentNoteNumber >= 4 &&
            !hintsDismissed.trash_drag &&
            !isSettingTrashHome &&
            !isDraggingTrash &&
            !catInTrash &&
            !trashIsTipped &&
            trashBubble.classList.contains("hidden");
        trashHintBubble.classList.toggle("hidden", !shouldShowTrashHint);
    }

    if (catHintBubble) {
        const shouldShowCatHint =
            currentNoteNumber >= 3 &&
            !hintsDismissed.cat_interact &&
            catHasAppeared &&
            !catInTrash &&
            !catEscapingTrash &&
            !catBusy &&
            !isDraggingCat &&
            !isCatFalling &&
            catBubble.classList.contains("hidden");
        catHintBubble.classList.toggle("hidden", !shouldShowCatHint);
    }
}

function dismissHint(hintKey) {
    if (!hintKey || hintsDismissed[hintKey]) return;
    hintsDismissed[hintKey] = true;
    syncHintBubbles();
    fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            hints_dismissed: { [hintKey]: true },
        }),
    }).catch(() => {
        // 前端已即時關閉提示
    });
}

function showCatBubble(text, duration = 2000, isNew = false) {
    clearTimeout(catBubbleTimer);
    catBubble.textContent = text;
    catBubble.classList.toggle("is-new-discovery", Boolean(isNew));
    catBubble.classList.remove("hidden");
    syncHintBubbles();
    if (duration > 0) {
        catBubbleTimer = setTimeout(() => {
            catBubble.classList.add("hidden");
            catBubble.classList.remove("is-new-discovery");
            syncHintBubbles();
        }, duration);
    }
}

function showTrashBubble(text, duration = 2000, isNew = false) {
    clearTimeout(trashBubbleTimer);
    trashBubble.textContent = text;
    trashBubble.classList.toggle("is-new-discovery", Boolean(isNew));
    trashBubble.classList.remove("hidden");
    syncHintBubbles();
    if (duration > 0) {
        trashBubbleTimer = setTimeout(() => {
            trashBubble.classList.add("hidden");
            trashBubble.classList.remove("is-new-discovery");
            syncHintBubbles();
        }, duration);
    }
}

// =========================================================
// 貓咪喵語播放與台詞圖鑑蒐集系統
// =========================================================

function getUnlockedCount() {
    return Object.keys(unlockedLines).length;
}

function updateCodexBadge() {
    const unlockedCount = getUnlockedCount();
    const totalCount = CAT_LINES_CATALOG.length;
    if (codexBadgeCount) {
        codexBadgeCount.textContent = `${unlockedCount}/${totalCount}`;
    }
}

function showNewDiscoveryFeedback(line) {
    lastDiscoveredCategory = line.category || "all";
    if (codexNewDot) {
        codexNewDot.classList.remove("hidden");
    }
    if (codexToggleBtn) {
        codexToggleBtn.classList.remove("is-pop");
        void codexToggleBtn.offsetWidth;
        codexToggleBtn.classList.add("is-pop");
    }
    if (codexToast && codexToastText) {
        clearTimeout(codexToastTimer);
        codexToastText.textContent = `收錄新貓語「${line.meow}」`;
        codexToast.classList.remove("hidden");
        codexToastTimer = setTimeout(() => {
            codexToast.classList.add("hidden");
        }, 2800);
    }
}

function recordCatLineUnlock(lineId) {
    const line = CAT_LINES_MAP.get(lineId);
    if (!line) return false;

    const isNew = !unlockedLines[lineId];
    if (isNew) {
        unlockedLines[lineId] = { count: 1, first_seen: new Date().toISOString() };
        recentNewLineIds.add(lineId);
        updateCodexBadge();
        showNewDiscoveryFeedback(line);
    } else {
        unlockedLines[lineId] = {
            ...unlockedLines[lineId],
            count: (unlockedLines[lineId].count || 1) + 1,
        };
    }

    fetch("/api/collection/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ line_id: lineId }),
    }).catch(() => {
        // 前端已即時更新顯示
    });

    if (codexModal && !codexModal.classList.contains("hidden")) {
        renderCodexModal();
    }

    return isNew;
}

function speakCatLine(lineId, duration = 2000) {
    const line = CAT_LINES_MAP.get(lineId);
    if (!line) {
        showCatBubble("喵～", duration, false);
        return;
    }
    const isNew = recordCatLineUnlock(line.id);
    showCatBubble(line.meow, duration, isNew);
}

function speakTrashLine(lineId, duration = 2000) {
    const line = CAT_LINES_MAP.get(lineId);
    if (!line) {
        showTrashBubble("（桶裡）喵嗚…", duration, false);
        return;
    }
    const isNew = recordCatLineUnlock(line.id);
    showTrashBubble(line.meow, duration, isNew);
}

function pickLineIdFromGroup(groupKey, fallbackId) {
    const ids = CAT_LINE_GROUPS[groupKey];
    if (Array.isArray(ids) && ids.length > 0) {
        return pickRandom(ids);
    }
    return fallbackId;
}

function speakRandomCatGroup(groupKey, duration = 2000, fallbackId = "idle_greet") {
    speakCatLine(pickLineIdFromGroup(groupKey, fallbackId), duration);
}

function speakRandomTrashGroup(groupKey, duration = 2000, fallbackId = "trash_mumble_1") {
    speakTrashLine(pickLineIdFromGroup(groupKey, fallbackId), duration);
}

function renderCodexModal() {
    if (!codexModal) return;

    const totalCount = CAT_LINES_CATALOG.length;
    const unlockedCount = getUnlockedCount();
    const pct = totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0;

    codexProgressText.textContent = `已蒐集 ${unlockedCount} / ${totalCount} 句（${pct}%）`;
    codexProgressFill.style.width = `${pct}%`;

    // 1. 繪製分類頁籤
    codexCategoryTabs.innerHTML = "";
    const tabDefs = [
        { id: "all", label: "✨ 全部", unlocked: unlockedCount, total: totalCount },
        ...CAT_LINE_CATEGORIES.map((cat) => {
            const catItems = CAT_LINES_CATALOG.filter((item) => item.category === cat.id);
            const catUnlocked = catItems.filter((item) => Boolean(unlockedLines[item.id])).length;
            return {
                id: cat.id,
                label: cat.label,
                unlocked: catUnlocked,
                total: catItems.length,
            };
        }),
    ];

    tabDefs.forEach((tab) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `codex-tab${activeCodexCategory === tab.id ? " is-active" : ""}`;
        btn.setAttribute("role", "tab");
        btn.setAttribute("aria-selected", String(activeCodexCategory === tab.id));

        const labelSpan = document.createElement("span");
        labelSpan.textContent = tab.label;
        const countSpan = document.createElement("span");
        countSpan.className = "codex-tab-count";
        countSpan.textContent = `${tab.unlocked}/${tab.total}`;

        btn.appendChild(labelSpan);
        btn.appendChild(countSpan);
        btn.addEventListener("click", () => {
            activeCodexCategory = tab.id;
            renderCodexModal();
        });
        codexCategoryTabs.appendChild(btn);
    });

    // 2. 繪製各分類台詞卡片
    codexList.innerHTML = "";
    const visibleCategories =
        activeCodexCategory === "all"
            ? CAT_LINE_CATEGORIES
            : CAT_LINE_CATEGORIES.filter((cat) => cat.id === activeCodexCategory);

    visibleCategories.forEach((cat) => {
        const items = CAT_LINES_CATALOG.filter((item) => item.category === cat.id);
        const catUnlocked = items.filter((item) => Boolean(unlockedLines[item.id])).length;

        const section = document.createElement("section");
        section.className = "codex-section";

        const head = document.createElement("div");
        head.className = "codex-section-head";

        const title = document.createElement("span");
        title.className = "codex-section-title";
        title.textContent = `${cat.label}（${catUnlocked}/${items.length}）`;

        const hint = document.createElement("span");
        hint.className = "codex-section-hint";
        hint.textContent = cat.hint;

        head.appendChild(title);
        head.appendChild(hint);
        section.appendChild(head);

        const grid = document.createElement("div");
        grid.className = "codex-grid";

        items.forEach((item) => {
            const entry = unlockedLines[item.id];
            const isUnlocked = Boolean(entry);
            const isRecent = recentNewLineIds.has(item.id);

            const card = document.createElement("article");
            card.className = `codex-card${isUnlocked ? "" : " is-locked"}${isRecent ? " is-recent" : ""}`;

            const avatar = document.createElement("div");
            avatar.className = "codex-avatar";
            const img = document.createElement("img");
            img.src = CAT_SPRITES[item.expression] || CAT_SPRITES.front;
            img.alt = isUnlocked ? "貓咪表情" : "未解鎖貓語";
            img.draggable = false;
            avatar.appendChild(img);

            const body = document.createElement("div");
            body.className = "codex-card-body";

            const meowEl = document.createElement("div");
            meowEl.className = "codex-meow";
            meowEl.textContent = isUnlocked ? item.meow : "？？？";

            const meaningEl = document.createElement("div");
            meaningEl.className = "codex-meaning";
            meaningEl.textContent = isUnlocked ? `（${item.meaning}）` : "（尚未收錄這句貓語…）";

            body.appendChild(meowEl);
            body.appendChild(meaningEl);

            if (isUnlocked) {
                const meta = document.createElement("div");
                meta.className = "codex-meta";

                if (isRecent) {
                    const newTag = document.createElement("span");
                    newTag.className = "codex-new-tag";
                    newTag.textContent = "NEW";
                    meta.appendChild(newTag);
                }

                const seen = document.createElement("span");
                seen.className = "codex-seen-pill";
                seen.textContent = `聽過 ${entry.count || 1} 次`;
                meta.appendChild(seen);

                body.appendChild(meta);
            }

            card.appendChild(avatar);
            card.appendChild(body);
            grid.appendChild(card);
        });

        section.appendChild(grid);
        codexList.appendChild(section);
    });
}

function resetCodexConfirmState() {
    codexResetArmed = false;
    clearTimeout(codexResetConfirmTimer);
    if (resetCodexBtn) {
        resetCodexBtn.classList.remove("is-confirm");
        resetCodexBtn.textContent = "↺ 重置圖鑑";
    }
}

function openCodexModal(category = null) {
    if (!codexModal) return;
    setSettingsPopoverOpen(false);
    if (category) {
        activeCodexCategory = category;
    }
    if (codexNewDot) codexNewDot.classList.add("hidden");
    if (codexToast) codexToast.classList.add("hidden");
    resetCodexConfirmState();
    renderCodexModal();
    codexModal.classList.remove("hidden");
}

function closeCodexModal() {
    if (!codexModal) return;
    codexModal.classList.add("hidden");
    recentNewLineIds.clear();
    resetCodexConfirmState();
}

if (codexToggleBtn) {
    codexToggleBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    codexToggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openCodexModal();
    });
}

if (codexToast) {
    codexToast.addEventListener("pointerdown", (e) => e.stopPropagation());
    codexToast.addEventListener("click", (e) => {
        e.stopPropagation();
        openCodexModal(lastDiscoveredCategory);
    });
}

if (codexModal) {
    codexModal.addEventListener("pointerdown", (e) => e.stopPropagation());
}

if (codexBackdrop) {
    codexBackdrop.addEventListener("click", closeCodexModal);
}

if (codexCloseBtn) {
    codexCloseBtn.addEventListener("click", closeCodexModal);
}

if (resetCodexBtn) {
    resetCodexBtn.addEventListener("click", async () => {
        if (!codexResetArmed) {
            codexResetArmed = true;
            resetCodexBtn.classList.add("is-confirm");
            resetCodexBtn.textContent = "再點一次確認重置";
            clearTimeout(codexResetConfirmTimer);
            codexResetConfirmTimer = setTimeout(resetCodexConfirmState, 3000);
            return;
        }

        resetCodexConfirmState();
        try {
            await fetch("/api/collection/reset", { method: "POST" });
        } catch (_err) {
            // ignore
        }
        unlockedLines = {};
        recentNewLineIds.clear();
        updateCodexBadge();
        renderCodexModal();
    });
}

window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && codexModal && !codexModal.classList.contains("hidden")) {
        closeCodexModal();
    }
});

updateCodexBadge();

function updateBallTransform() {
    paperBall.style.left = `${ballX}px`;
    paperBall.style.top = `${ballY}px`;
    paperBall.style.transform = `translate(-50%, -50%) rotate(${ballAngle}deg) scale(${ballScale})`;
}

function spawnTrashSparkles() {
    trashSparkles.innerHTML = "";
    const symbols = ["✨", "⭐", "♡", "✨", "🌟"];
    symbols.forEach((sym, i) => {
        const el = document.createElement("span");
        el.className = "sparkle-particle";
        el.textContent = sym;
        const angle = (-150 + i * 32) * (Math.PI / 180);
        const dist = 36 + Math.random() * 24;
        el.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
        el.style.setProperty("--dy", `${Math.sin(angle) * dist - 14}px`);
        trashSparkles.appendChild(el);
    });
    setTimeout(() => {
        trashSparkles.innerHTML = "";
    }, 800);
}

function spawnMidairBurst(x, y) {
    const el = document.createElement("span");
    el.className = "midair-burst";
    el.textContent = "🐾✨";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    midairEffectLayer.appendChild(el);
    setTimeout(() => el.remove(), 580);
}

function spawnCatHearts() {
    const symbols = ["♡", "🐾", "✨"];
    for (let i = 0; i < 3; i++) {
        const el = document.createElement("span");
        el.className = "heart-float";
        el.textContent = symbols[i % symbols.length];
        el.style.setProperty("--hx", `${(i - 1) * 20 + (Math.random() * 10 - 5)}px`);
        el.style.animationDelay = `${i * 0.08}s`;
        catHearts.appendChild(el);
        setTimeout(() => el.remove(), 950);
    }
}

function triggerTrashLandBounce() {
    trashBin.classList.remove("land-bounce");
    void trashBin.offsetWidth;
    trashBin.classList.add("land-bounce");
    setTimeout(() => trashBin.classList.remove("land-bounce"), 360);
}

function triggerCatLandSquish() {
    catCharacter.classList.remove("is-landing");
    void catCharacter.offsetWidth;
    catCharacter.classList.add("is-landing");
    setTimeout(() => catCharacter.classList.remove("is-landing"), 380);
}

// 呼叫 Python 後端 API
async function reportThrowToPython(hitType, wasChased = false) {
    try {
        const response = await fetch("/api/throw-result", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ hit_type: hitType, was_chased: wasChased }),
        });
        if (!response.ok) throw new Error("API error");
        const data = await response.json();
        if (data.stats) {
            totalThrownCountEl.textContent = data.stats.total_thrown;
            catAssistCountEl.textContent = data.stats.cat_assists;
        }
        return data;
    } catch (_err) {
        const fallbackLineId =
            hitType === "cat_assist" ? (wasChased ? "chase_done_1" : "assist_1") : "direct_1";
        return {
            message:
                hitType === "cat_assist"
                    ? wasChased
                        ? "貓咪又跑又跳追著垃圾桶，終於成功把煩惱放進去了 🐾"
                        : "貓咪在空中攔截成功，幫你把煩惱拍進垃圾桶了 🐾"
                    : "太準了！煩惱成功丟進垃圾桶 ✨",
            cat_line_id: fallbackLineId,
            cat_bubble: CAT_LINES_MAP.get(fallbackLineId)?.meow || "喵～",
        };
    }
}

async function requestCatReactionFromPython(action = "poke") {
    try {
        const response = await fetch("/api/cat-interact", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
        });
        if (!response.ok) throw new Error("API error");
        return await response.json();
    } catch (_err) {
        const fallbackId = action === "idle" ? "idle_purr" : "poke_comfy";
        return {
            line_id: fallbackId,
            expression: "eyeclose",
            text: CAT_LINES_MAP.get(fallbackId)?.meow || "喵～",
        };
    }
}

function initScenePositions() {
    const defTrash = getDefaultTrashPosition();
    applyTrashPosition(defTrash.x, defTrash.y);
    trashHasMoved = false;
}

initScenePositions();

// =========================================================
// 長按拖曳垃圾桶 + 鬆手離地重力掉落地板
// =========================================================

function cancelTrashFall() {
    if (trashFallRafId) {
        cancelAnimationFrame(trashFallRafId);
        trashFallRafId = null;
    }
    isTrashFalling = false;
}

// 垃圾桶不在地板上時，因重力自然掉落回地板並輕微彈跳
function dropTrashToFloor(targetLandY) {
    cancelTrashFall();
    isTrashFalling = true;

    let vy = 0.08;
    let bounces = 0;
    let lastTime = performance.now();

    function fallStep(now) {
        if (isDraggingTrash) {
            cancelTrashFall();
            return;
        }

        const dt = Math.min(now - lastTime, 32);
        lastTime = now;

        vy += GAME.object_drop_gravity * dt;
        const nextY = trashY + vy * dt;

        if (nextY >= targetLandY) {
            applyTrashPosition(trashX, targetLandY);
            if (bounces === 0) {
                triggerTrashLandBounce();
            }
            vy = -Math.abs(vy) * 0.24;
            bounces += 1;

            if (bounces >= 2 || Math.abs(vy) < 0.16) {
                isTrashFalling = false;
                trashFallRafId = null;
                const defTrash = getDefaultTrashPosition();
                trashHasMoved = Math.hypot(trashX - defTrash.x, trashY - defTrash.y) > 14;
                return;
            }
        } else {
            applyTrashPosition(trashX, nextY);
        }

        trashFallRafId = requestAnimationFrame(fallStep);
    }

    trashFallRafId = requestAnimationFrame(fallStep);
}

function cancelTrashHoldTimer() {
    if (trashHoldTimer) {
        clearTimeout(trashHoldTimer);
        trashHoldTimer = null;
    }
    trashArea.classList.remove("is-holding");
}

function startTrashDragNow(pointerId) {
    cancelTrashHoldTimer();
    cancelTrashFall();

    if (catPushingTrash) {
        pushAbortRequested = true;
    }

    isDraggingTrash = true;
    trashArea.classList.add("is-dragging-trash");
    if (isSettingTrashHome) {
        pendingTrashHomeReset = false;
    } else {
        dismissHint("trash_drag");
    }
    syncHintBubbles();
    try {
        trashArea.setPointerCapture(pointerId);
    } catch (_err) {
        // window pointermove 會接手處理
    }

    lastTrashMoveSample = { x: trashX, y: trashY, t: performance.now() };
    trashMoveSpeed = 0;
}

trashArea.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // 貓咪正在從倒下的垃圾桶爬出來與扶正時，先暫停拖曳避免動畫錯亂
    if (catEscapingTrash || trashIsTipped) return;

    e.stopPropagation();
    const roomRect = getRoomRect();
    const localX = e.clientX - roomRect.left;
    const localY = e.clientY - roomRect.top;

    trashPressOrigin = { x: localX, y: localY };
    trashDragOffset = { x: trashX - localX, y: trashY - localY };

    const pointerId = e.pointerId;

    // 若已開啟「設定初始位」模式，不需長按即可直接拖曳調整！
    if (isSettingTrashHome) {
        startTrashDragNow(pointerId);
        return;
    }

    cancelTrashHoldTimer();
    trashArea.classList.add("is-holding");

    trashHoldTimer = setTimeout(() => {
        trashHoldTimer = null;
        startTrashDragNow(pointerId);
    }, GAME.trash_long_press_ms);
});

// =========================================================
// 右上角「⚙️ 設定」面板：垃圾桶大小、貓咪大小、垃圾桶初始位置（Python 存檔）
// =========================================================

function applyScalesToUI(trashScale, catScale) {
    currentTrashScale = Number(clamp(trashScale, 0.7, 2.2).toFixed(1));
    currentCatScale = Number(clamp(catScale, 0.6, 3.5).toFixed(1));
    room.style.setProperty("--trash-scale", String(currentTrashScale));
    room.style.setProperty("--cat-scale", String(currentCatScale));
    trashScaleValueEl.textContent = `${currentTrashScale.toFixed(1)}x`;
    catScaleValueEl.textContent = `${currentCatScale.toFixed(1)}x`;
}

async function persistScalesToPython() {
    try {
        await fetch("/api/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                trash_scale: currentTrashScale,
                cat_scale: currentCatScale,
            }),
        });
    } catch (_err) {
        // 本地已經即時生效
    }
}

function setSettingsPopoverOpen(open) {
    settingsPopover.classList.toggle("hidden", !open);
    settingsToggleBtn.classList.toggle("is-active", open);
    settingsToggleBtn.setAttribute("aria-expanded", String(open));
}

settingsToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = settingsPopover.classList.contains("hidden");
    setSettingsPopoverOpen(willOpen);
});

settingsPopover.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
});

// 點擊畫面其他區域時自動收起設定面板
window.addEventListener("pointerdown", (e) => {
    if (
        !settingsPopover.classList.contains("hidden") &&
        !settingsPopover.contains(e.target) &&
        !settingsToggleBtn.contains(e.target)
    ) {
        setSettingsPopoverOpen(false);
    }
});

trashSizeDownBtn.addEventListener("click", () => {
    applyScalesToUI(currentTrashScale - 0.1, currentCatScale);
    persistScalesToPython();
});

trashSizeUpBtn.addEventListener("click", () => {
    applyScalesToUI(currentTrashScale + 0.1, currentCatScale);
    persistScalesToPython();
});

catSizeDownBtn.addEventListener("click", () => {
    applyScalesToUI(currentTrashScale, currentCatScale - 0.1);
    persistScalesToPython();
});

catSizeUpBtn.addEventListener("click", () => {
    applyScalesToUI(currentTrashScale, currentCatScale + 0.1);
    persistScalesToPython();
});

function enterTrashHomeSettingMode() {
    setSettingsPopoverOpen(false);
    isSettingTrashHome = true;
    pendingTrashHomeReset = false;
    trashArea.classList.add("is-setting-home");
    trashHomeActionBar.classList.remove("hidden");
    if (deskPanel) deskPanel.classList.add("is-locked-for-setting");
    if (trashHomeConfirmBanner) trashHomeConfirmBanner.classList.remove("hidden");
    worryInput.blur();
    worryInput.disabled = true;
    doneWritingBtn.disabled = true;
    writeAgainBtn.disabled = true;
    syncHintBubbles();
}

function exitTrashHomeSettingMode() {
    isSettingTrashHome = false;
    pendingTrashHomeReset = false;
    trashArea.classList.remove("is-setting-home");
    trashHomeActionBar.classList.add("hidden");
    if (deskPanel) deskPanel.classList.remove("is-locked-for-setting");
    if (trashHomeConfirmBanner) trashHomeConfirmBanner.classList.add("hidden");
    worryInput.disabled = false;
    doneWritingBtn.disabled = false;
    writeAgainBtn.disabled = false;
    syncHintBubbles();
    if (phase === "writing") {
        worryInput.focus();
    }
}

startTrashHomeBtn.addEventListener("click", enterTrashHomeSettingMode);

async function confirmTrashHomePosition() {
    cancelTrashFall();
    const mode = isMobileViewport() ? "mobile" : "desktop";

    if (pendingTrashHomeReset) {
        try {
            const resp = await fetch("/api/trash-position", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ mode, reset: true }),
            });
            const data = await resp.json();
            if (data.ok && data.settings?.custom_trash_pos) {
                customTrashPos = data.settings.custom_trash_pos;
            }
        } catch (_err) {
            customTrashPos[mode] = null;
        }

        const defPos = getDefaultTrashPosition();
        applyTrashPosition(defPos.x, defPos.y);
    } else {
        const roomRect = getRoomRect();
        const floor = getFloorBounds();
        const saveY = clamp(trashY, floor.minStandingY, floor.maxStandingY);
        applyTrashPosition(trashX, saveY);

        const xPercent = (trashX / Math.max(1, roomRect.width)) * 100;
        const yPercent = (saveY / Math.max(1, roomRect.height)) * 100;

        try {
            const resp = await fetch("/api/trash-position", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    mode,
                    x_percent: xPercent,
                    y_percent: yPercent,
                }),
            });
            const data = await resp.json();
            if (data.ok && data.settings?.custom_trash_pos) {
                customTrashPos = data.settings.custom_trash_pos;
            }
        } catch (_err) {
            customTrashPos[mode] = { x_percent: xPercent, y_percent: yPercent };
        }
    }

    trashHasMoved = false;
    shouldReturnTrashOnNextNote = false;
    exitTrashHomeSettingMode();
}

saveTrashHomeBtn.addEventListener("click", confirmTrashHomePosition);
if (confirmTrashHomeBannerBtn) {
    confirmTrashHomeBannerBtn.addEventListener("click", confirmTrashHomePosition);
}

resetTrashHomeBtn.addEventListener("click", () => {
    cancelTrashFall();
    const sysDefPos = getSystemDefaultTrashPosition();
    applyTrashPosition(sysDefPos.x, sysDefPos.y);
    pendingTrashHomeReset = true;
});

resetStatsBtn.addEventListener("click", async () => {
    try {
        const resp = await fetch("/api/stats/reset", {
            method: "POST",
        });
        const data = await resp.json();
        if (data.ok && data.stats) {
            totalThrownCountEl.textContent = data.stats.total_thrown;
            catAssistCountEl.textContent = data.stats.cat_assists;
        } else {
            totalThrownCountEl.textContent = "0";
            catAssistCountEl.textContent = "0";
        }
    } catch (_err) {
        totalThrownCountEl.textContent = "0";
        catAssistCountEl.textContent = "0";
    }

    setSettingsPopoverOpen(false);
});

resetAllSettingsBtn.addEventListener("click", async () => {
    try {
        const resp = await fetch("/api/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reset_all: true }),
        });
        const data = await resp.json();
        if (data.ok && data.settings) {
            customTrashPos = data.settings.custom_trash_pos;
            applyScalesToUI(data.settings.trash_scale, data.settings.cat_scale);
            hintsDismissed = {
                trash_drag: Boolean(data.settings.hints_dismissed?.trash_drag),
                cat_interact: Boolean(data.settings.hints_dismissed?.cat_interact),
            };
        }
        if (data.ok && data.stats) {
            totalThrownCountEl.textContent = data.stats.total_thrown;
            catAssistCountEl.textContent = data.stats.cat_assists;
        } else {
            totalThrownCountEl.textContent = "0";
            catAssistCountEl.textContent = "0";
        }
    } catch (_err) {
        customTrashPos = { desktop: null, mobile: null };
        applyScalesToUI(GAME.trash_scale, GAME.cat_scale);
        hintsDismissed = { trash_drag: false, cat_interact: false };
        totalThrownCountEl.textContent = "0";
        catAssistCountEl.textContent = "0";
    }

    const defPos = getDefaultTrashPosition();
    applyTrashPosition(defPos.x, defPos.y);
    trashHasMoved = false;
    shouldReturnTrashOnNextNote = false;
    currentNoteNumber = phase === "done" ? 0 : 1;
    exitTrashHomeSettingMode();
    setSettingsPopoverOpen(false);
    syncHintBubbles();
});

applyScalesToUI(currentTrashScale, currentCatScale);

window.addEventListener("pointermove", (e) => {
    const roomRect = getRoomRect();
    const localX = e.clientX - roomRect.left;
    const localY = e.clientY - roomRect.top;

    // A. 處理垃圾桶長按與拖曳
    if (trashHoldTimer && !isDraggingTrash) {
        if (Math.hypot(localX - trashPressOrigin.x, localY - trashPressOrigin.y) > 16) {
            cancelTrashHoldTimer();
        }
    } else if (isDraggingTrash) {
        const binW = trashBin.offsetWidth || 96;
        const binH = trashBin.offsetHeight || 112;
        const nextX = clamp(localX + trashDragOffset.x, binW * 0.55, roomRect.width - binW * 0.55);
        // 允許拉高到空中（脫離地板），鬆手會靠重力掉回地板
        const nextY = clamp(localY + trashDragOffset.y, binH + 42, roomRect.height - 20);

        const now = performance.now();
        const dt = Math.max(8, now - lastTrashMoveSample.t);
        trashMoveSpeed = Math.hypot(nextX - lastTrashMoveSample.x, nextY - lastTrashMoveSample.y) / dt;
        lastTrashMoveSample = { x: nextX, y: nextY, t: now };

        applyTrashPosition(nextX, nextY);

        const defTrash = getDefaultTrashPosition();
        if (Math.hypot(trashX - defTrash.x, trashY - defTrash.y) > 14) {
            trashHasMoved = true;
        }
    }

    // B. 處理貓咪拖曳
    if (catPointerDown) {
        handleCatPointerMove(localX, localY, roomRect);
    }
});

function releaseTrashDrag(wasCanceled = false) {
    const wasHolding = Boolean(trashHoldTimer);
    cancelTrashHoldTimer();

    if (!isDraggingTrash) {
        // 如果貓咪被關在垃圾桶裡，輕戳垃圾桶就會累積搖晃直到戳倒救出貓咪！
        if (wasHolding && !wasCanceled && catInTrash && !trashIsTipped && !catEscapingTrash) {
            handlePokeTrashWhileCatTrapped();
            return;
        }
        return;
    }

    isDraggingTrash = false;
    trashMoveSpeed = 0;
    trashArea.classList.remove("is-dragging-trash");

    const floor = getFloorBounds();
    if (trashY < floor.minStandingY) {
        // 不在地板上 → 因重力掉回地板！
        dropTrashToFloor(floor.minStandingY + 6);
    } else {
        const defTrash = getDefaultTrashPosition();
        trashHasMoved = Math.hypot(trashX - defTrash.x, trashY - defTrash.y) > 14;
    }
    syncHintBubbles();
}

window.addEventListener("pointerup", () => {
    releaseTrashDrag(false);
    releaseCatPointer(false);
});
window.addEventListener("pointercancel", () => {
    releaseTrashDrag(true);
    releaseCatPointer(true);
});

// =========================================================
// 貓咪可拖曳（不轉向，改以彈簧慣性物理做出 Q 彈果凍晃動感！）
// =========================================================

function stopCatDragSpringLoop() {
    if (catSpringRafId) {
        cancelAnimationFrame(catSpringRafId);
        catSpringRafId = null;
    }
    catDragVx = 0;
    catDragVy = 0;
    catSpringState = {
        tilt: 0,
        tiltVel: 0,
        stretchY: 1,
        stretchVel: 0,
        skewX: 0,
        skewVel: 0,
    };
    catSpriteWrap.style.transform = "";
}

function startCatDragSpringLoop() {
    stopCatDragSpringLoop();
    let lastTime = performance.now();

    function springStep(now) {
        if (!isDraggingCat) {
            stopCatDragSpringLoop();
            return;
        }

        const dt = Math.min(now - lastTime, 32);
        lastTime = now;
        const step = dt / 16;

        // 如果滑鼠或手指暫時停住，讓速度自然衰減回 0，身體就會因慣性 Q 彈回擺！
        if (now - catLastDragSample.t > 36) {
            const decay = Math.pow(0.74, step);
            catDragVx *= decay;
            catDragVy *= decay;
        }

        // 依移動速度算出目標傾角、上下拉扯與水平剪力（不轉向，單純果凍般軟 Q 擺動）
        const targetTilt = clamp(-catDragVx * 20, -30, 30);
        const targetStretchY = clamp(1 + Math.abs(catDragVy) * 0.24 - Math.abs(catDragVx) * 0.08, 0.80, 1.26);
        const targetSkewX = clamp(-catDragVx * 11, -18, 18);

        // 彈簧-阻尼公式（調校出軟綿 Q 彈麻糬手感）
        const s = catSpringState;
        s.tiltVel = (s.tiltVel + (targetTilt - s.tilt) * 0.16 * step) * Math.pow(0.83, step);
        s.tilt += s.tiltVel * step;

        s.stretchVel = (s.stretchVel + (targetStretchY - s.stretchY) * 0.22 * step) * Math.pow(0.80, step);
        s.stretchY += s.stretchVel * step;

        s.skewVel = (s.skewVel + (targetSkewX - s.skewX) * 0.18 * step) * Math.pow(0.82, step);
        s.skewX += s.skewVel * step;

        // 體積守恆：拉長時變瘦、壓扁時變寬，才會超級 Q 彈！
        const stretchY = clamp(s.stretchY, 0.76, 1.32);
        const stretchX = clamp(1 / Math.sqrt(stretchY), 0.78, 1.28);

        catSpriteWrap.style.transform =
            `rotate(${s.tilt.toFixed(2)}deg) skewX(${s.skewX.toFixed(2)}deg) scale(${stretchX.toFixed(3)}, ${stretchY.toFixed(3)})`;

        catSpringRafId = requestAnimationFrame(springStep);
    }

    catSpringRafId = requestAnimationFrame(springStep);
}

function cancelCatFall() {
    if (catFallRafId) {
        cancelAnimationFrame(catFallRafId);
        catFallRafId = null;
    }
    isCatFalling = false;
}

function dropCatToFloor(targetFloorY, silent = false) {
    return new Promise((resolve) => {
        cancelCatFall();
        isCatFalling = true;
        catCharacter.classList.add("no-transition");

        let vy = 0.08;
        let lastTime = performance.now();

        function step(now) {
            if (isDraggingCat) {
                cancelCatFall();
                resolve(false);
                return;
            }

            const dt = Math.min(now - lastTime, 32);
            lastTime = now;

            vy += GAME.object_drop_gravity * dt;
            const nextY = catY + vy * dt;

            if (nextY >= targetFloorY) {
                setCatFramePosition(catX, targetFloorY);
                isCatFalling = false;
                catFallRafId = null;
                catCharacter.classList.remove("no-transition", "is-leaping");
                triggerCatLandSquish();

                if (!silent) {
                    setCatExpression("eyeclose", 1600);
                    speakCatLine("drag_land_air", 1600);
                }
                resolve(true);
                return;
            }

            setCatFramePosition(catX, nextY);
            catFallRafId = requestAnimationFrame(step);
        }

        catFallRafId = requestAnimationFrame(step);
    });
}

catCharacter.addEventListener("pointerdown", (e) => {
    if (!catHasAppeared) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // 正在空中攔截或追紙團時不中斷救援流程
    if (phase === "cat_rescue") return;

    e.stopPropagation();
    cancelCatFall();

    const roomRect = getRoomRect();
    const localX = e.clientX - roomRect.left;
    const localY = e.clientY - roomRect.top;

    catPointerDown = true;
    isDraggingCat = false;
    catPointerId = e.pointerId;
    catPressOrigin = { x: localX, y: localY };
    catDragOffset = { x: catX - localX, y: catY - localY };
    catLastDragSample = { x: catX, y: catY, t: performance.now() };

    try {
        catCharacter.setPointerCapture(e.pointerId);
    } catch (_err) {
        // window pointermove 會接手處理
    }
});

function handleCatPointerMove(localX, localY, roomRect) {
    if (!catPointerDown) return;

    if (!isDraggingCat) {
        if (Math.hypot(localX - catPressOrigin.x, localY - catPressOrigin.y) <= 8) {
            return;
        }
        // 開始拖曳貓咪！
        isDraggingCat = true;
        dismissHint("cat_interact");
        if (catPushingTrash) {
            pushAbortRequested = true;
        }
        clearTimeout(catIdleTimer);
        catBusy = true;

        catCharacter.classList.remove("is-hopping", "is-poked", "is-landing", "is-pushing", "is-idle-wiggle", "face-left");
        catCharacter.classList.add("no-transition", "is-dragging-cat");
        setCatExpression("wow");
        speakRandomCatGroup("drag", 2400, "drag_1");
        catLastDragSample = { x: catX, y: catY, t: performance.now() };
        startCatDragSpringLoop();
    }

    const catW = catCharacter.offsetWidth || 105;
    const catH = catCharacter.offsetHeight || 105;
    const minCatX = Math.min(catW * 0.35, roomRect.width * 0.42);
    const minCatY = Math.min(catH * 0.65 + 24, roomRect.height * 0.55);
    const nextX = clamp(localX + catDragOffset.x, minCatX, roomRect.width - minCatX);
    const nextY = clamp(localY + catDragOffset.y, minCatY, roomRect.height - 14);

    // 記錄滑鼠/手指即時速度，給彈簧物理做出 Q 彈慣性（不左右翻轉方向）
    const now = performance.now();
    const dt = Math.max(8, now - catLastDragSample.t);
    const instantVx = (nextX - catLastDragSample.x) / dt;
    const instantVy = (nextY - catLastDragSample.y) / dt;
    catDragVx = catDragVx * 0.45 + instantVx * 0.55;
    catDragVy = catDragVy * 0.45 + instantVy * 0.55;
    catLastDragSample = { x: nextX, y: nextY, t: now };

    setCatFramePosition(nextX, nextY);

    // 拖曳貓咪靠近垃圾桶口時，給出即將掉進去的警示反應！
    if (!trashIsTipped && isCatOverTrashMouth(nextX, nextY)) {
        if (!trashArea.classList.contains("is-cat-hover-target")) {
            trashArea.classList.add("is-cat-hover-target");
            speakCatLine("drag_hover_trash", 1800);
        }
    } else {
        trashArea.classList.remove("is-cat-hover-target");
    }
}

async function releaseCatPointer(wasCanceled = false) {
    if (!catPointerDown) return;
    catPointerDown = false;

    if (catPointerId !== null) {
        try {
            catCharacter.releasePointerCapture(catPointerId);
        } catch (_err) {
            // ignore
        }
        catPointerId = null;
    }

    // 沒有明顯拖動 → 視為輕點「戳貓咪」！
    if (!isDraggingCat) {
        if (!wasCanceled && !catBusy) {
            handleCatPoke();
        }
        return;
    }

    isDraggingCat = false;
    stopCatDragSpringLoop();
    catCharacter.classList.remove("is-dragging-cat", "face-left");
    trashArea.classList.remove("is-cat-hover-target");

    // 彩蛋判定：如果放手時把貓咪拖進了垃圾桶裡 → 觸發掉進垃圾桶動畫！
    if (!wasCanceled && !trashIsTipped && isCatOverTrashMouth(catX, catY)) {
        await dropCatIntoTrashCan();
        return;
    }

    const floor = getFloorBounds();
    if (catY < floor.minStandingY) {
        // 在空中鬆手 → 貓咪靠重力落回地板！
        const landed = await dropCatToFloor(floor.minStandingY + 6, false);
        if (landed && !isDraggingCat && phase !== "cat_rescue" && !catInTrash) {
            catBusy = false;
            syncHintBubbles();
            scheduleNextIdleAction();
        }
    } else {
        // 放在地板上 → 直接舒服坐好待機
        catCharacter.classList.remove("no-transition");
        triggerCatLandSquish();
        setCatExpression("eyeclose", 1600);
        speakCatLine("drag_land_floor", 1600);
        catBusy = false;
        syncHintBubbles();
        scheduleNextIdleAction();
    }
}

// =========================================================
// 彩蛋：把貓咪丟進垃圾桶 → 消失不幫忙 → 連戳 3~6 下戳倒垃圾桶 → 貓咪爬出來並扶正
// =========================================================

function isCatOverTrashMouth(x, y) {
    const trash = getTrashInfoInRoom();
    const catH = catCharacter.offsetHeight || 105;
    const catCenterY = y - catH * 0.45;
    return (
        x >= trash.left + trash.width * 0.06 &&
        x <= trash.right - trash.width * 0.06 &&
        catCenterY >= trash.top - 44 &&
        catCenterY <= trash.bottom - 8
    );
}

function scheduleTrappedMumble() {
    clearTimeout(trappedMumbleTimer);
    if (!catInTrash || catEscapingTrash || trashIsTipped) return;

    const delay = 4200 + Math.random() * 2600;
    trappedMumbleTimer = setTimeout(() => {
        if (!catInTrash || catEscapingTrash || trashIsTipped) return;

        trashBin.classList.remove("is-muffled-wiggle");
        void trashBin.offsetWidth;
        trashBin.classList.add("is-muffled-wiggle");
        setTimeout(() => trashBin.classList.remove("is-muffled-wiggle"), 450);

        speakRandomTrashGroup("trapped_mumble", 2200, "trash_mumble_1");
        scheduleTrappedMumble();
    }, delay);
}

async function dropCatIntoTrashCan() {
    catInTrash = true;
    catBusy = true;
    catEscapingTrash = false;
    trashIsTipped = false;
    trashPokeCount = 0;
    // 隨機需要戳 3~6 下才能把垃圾桶戳倒
    trashPokesNeeded = 3 + Math.floor(Math.random() * 4);
    clearTimeout(catIdleTimer);

    const trash = getTrashInfoInRoom();
    const startX = catX;
    const startY = catY;
    const targetX = trash.centerX;
    const targetY = trash.mouthY + 56;
    const duration = 420;
    const startTime = performance.now();

    catCharacter.classList.add("no-transition");
    setCatExpression("wow");
    speakCatLine("trash_dive", 900);

    // 掉進垃圾桶動畫：微微上拋後旋轉縮小鑽進桶口
    await new Promise((resolve) => {
        function dive(now) {
            const t = clamp((now - startTime) / duration, 0, 1);
            const inv = 1 - t;
            const ctrlX = (startX + targetX) / 2;
            const ctrlY = Math.min(startY, targetY) - 55;

            const curX = inv * inv * startX + 2 * inv * t * ctrlX + t * t * targetX;
            const curY = inv * inv * startY + 2 * inv * t * ctrlY + t * t * targetY;
            setCatFramePosition(curX, curY);

            const scale = 1 - t * 0.72;
            const rot = t * 240;
            catSpriteWrap.style.transform = `rotate(${rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
            catCharacter.style.opacity = t > 0.72 ? String(clamp(1 - (t - 0.72) / 0.28, 0, 1)) : "1";

            if (t < 1) {
                requestAnimationFrame(dive);
            } else {
                resolve();
            }
        }
        requestAnimationFrame(dive);
    });

    // 貓咪完全消失進垃圾桶內
    catCharacter.classList.add("cat-hidden");
    catCharacter.style.opacity = "";
    catSpriteWrap.style.transform = "";
    catBubble.classList.add("hidden");

    // 垃圾桶重重晃一下並冒出悶悶的求救聲
    trashBin.classList.remove("success");
    void trashBin.offsetWidth;
    trashBin.classList.add("success");
    spawnTrashSparkles();

    speakTrashLine("trash_trapped_init", 2800);

    scheduleTrappedMumble();
}

function handlePokeTrashWhileCatTrapped() {
    trashPokeCount += 1;
    const roomRect = getRoomRect();
    const tipDir = trashX > roomRect.width * 0.56 ? -1 : 1;

    if (trashPokeCount < trashPokesNeeded) {
        // 每戳一下就更歪一點＋大力晃動
        const tiltDeg = ((trashPokeCount / trashPokesNeeded) * 34 * tipDir).toFixed(1);
        trashBin.style.setProperty("--trash-tilt", `${tiltDeg}deg`);
        trashBin.classList.remove("is-poked-shake");
        void trashBin.offsetWidth;
        trashBin.classList.add("is-poked-shake");
        setTimeout(() => trashBin.classList.remove("is-poked-shake"), 300);

        speakRandomTrashGroup("trapped_poke", 1600, "trash_poke_1");
        return;
    }

    // 達到 3~6 下：把垃圾桶戳倒，救出貓咪！
    tipTrashAndRescueCat(tipDir);
}

async function tipTrashAndRescueCat(tipDir) {
    catEscapingTrash = true;
    trashIsTipped = true;
    clearTimeout(trappedMumbleTimer);

    const roomRect = getRoomRect();
    const floor = getFloorBounds();
    const binW = trashBin.offsetWidth || 135;
    const binH = trashBin.offsetHeight || 155;

    // 1. 垃圾桶啪一聲倒在木頭地板上
    trashBin.classList.remove("is-poked-shake", "is-muffled-wiggle");
    trashBin.style.setProperty("--trash-tilt", "0deg");
    trashBin.classList.add(tipDir > 0 ? "is-tipped-right" : "is-tipped-left");
    spawnTrashSparkles();
    speakTrashLine("trash_tipped", 1100);

    await wait(440);

    // 2. 貓咪從倒下的垃圾桶口爬出來
    const crawlFloorY = clamp(trashY + 4, floor.minStandingY + 4, floor.maxStandingY);
    const startOutX = clamp(trashX + tipDir * (binH * 0.56), 54, roomRect.width - 54);
    const endOutX = clamp(trashX + tipDir * (binH * 0.96), 62, roomRect.width - 62);

    catCharacter.classList.add("no-transition");
    if (tipDir < 0) {
        catCharacter.classList.add("face-left");
    } else {
        catCharacter.classList.remove("face-left");
    }
    setCatFramePosition(startOutX, crawlFloorY);
    setCatExpression("wow");
    catCharacter.classList.remove("cat-hidden");
    speakCatLine("trash_crawl_out", 1700);

    const crawlDuration = 480;
    const crawlStart = performance.now();
    await new Promise((resolve) => {
        function crawl(now) {
            const t = clamp((now - crawlStart) / crawlDuration, 0, 1);
            const ease = 1 - Math.pow(1 - t, 2);
            const curX = startOutX + (endOutX - startOutX) * ease;
            const hopY = Math.sin(t * Math.PI) * 26;
            setCatFramePosition(curX, crawlFloorY - hopY);

            const scale = 0.35 + 0.65 * ease;
            catSpriteWrap.style.transform = `scale(${scale.toFixed(3)})`;

            if (t < 1) {
                requestAnimationFrame(crawl);
            } else {
                resolve();
            }
        }
        requestAnimationFrame(crawl);
    });

    catSpriteWrap.style.transform = "";
    catCharacter.classList.remove("no-transition");
    triggerCatWiggle();
    await wait(460);

    // 3. 貓咪走回倒下的垃圾桶旁，把垃圾桶扶正！
    const rightingX = clamp(trashX + tipDir * Math.max(62, binW * 0.55), 54, roomRect.width - 54);
    if (rightingX > trashX) {
        catCharacter.classList.add("face-left");
    } else {
        catCharacter.classList.remove("face-left");
    }
    catCharacter.classList.add("is-hopping");
    setCatPosition(rightingX, crawlFloorY, false);
    await wait(420);
    catCharacter.classList.remove("is-hopping");

    setCatExpression("handup");
    catCharacter.classList.add("is-swatting");
    speakCatLine("trash_righting", 1600);

    await wait(190);

    // 垃圾桶彈回正立狀態
    trashBin.classList.remove("is-tipped-right", "is-tipped-left");
    trashBin.style.setProperty("--trash-tilt", "0deg");
    triggerTrashLandBounce();
    trashIsTipped = false;

    await wait(340);
    catCharacter.classList.remove("is-swatting");

    // 4. 貓咪露出得意微笑，回到待機，一切回歸正常！
    setCatExpression("eyeclose");
    speakCatLine("trash_righted", 2400);
    await wait(520);

    const idlePos = getCatIdlePosition();
    if (idlePos.x < catX) {
        catCharacter.classList.add("face-left");
    } else {
        catCharacter.classList.remove("face-left");
    }
    catCharacter.classList.add("is-hopping");
    setCatPosition(idlePos.x, idlePos.y, false);
    await wait(520);
    catCharacter.classList.remove("is-hopping", "face-left");

    setCatExpression("front");
    catInTrash = false;
    catEscapingTrash = false;
    catBusy = false;
    trashPokeCount = 0;

    syncHintBubbles();
    scheduleNextIdleAction();
}

// =========================================================
// 第一部分：寫下煩惱 → 保留原樣紙條
// （開始寫下一張紙條時，貓咪把移走的垃圾桶推回原位）
// =========================================================

worryInput.addEventListener("input", () => {
    if (
        phase === "writing" &&
        shouldReturnTrashOnNextNote &&
        trashHasMoved &&
        !isDraggingTrash &&
        !catPushingTrash &&
        !catBusy &&
        !catInTrash &&
        !trashIsTipped &&
        worryInput.value.trim().length > 0
    ) {
        shouldReturnTrashOnNextNote = false;
        catPushTrashBackToDefault();
    }
});

function enterCrumpleStage() {
    if (isSettingTrashHome || phase !== "writing") return;
    const text = worryInput.value.trim();
    if (!text) {
        worryInput.focus();
        return;
    }

    phase = "crumpling";
    paperText.textContent = text;

    writeArea.classList.add("hidden");
    crumpleArea.classList.remove("hidden");

    resetPaperNoteVisuals();
    prepareCrumpleCanvas();
}

doneWritingBtn.addEventListener("click", enterCrumpleStage);

worryInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        enterCrumpleStage();
    }
});

// =========================================================
// 第二部分：畫圈圈揉紙 + 紙條隨程度逐步變皺
// =========================================================

function generateCreaseSeeds() {
    creaseSeeds = [];
    for (let i = 0; i < 26; i++) {
        const x1 = 0.05 + Math.random() * 0.9;
        const y1 = 0.05 + Math.random() * 0.9;
        const angle = Math.random() * Math.PI * 2;
        const len = 0.18 + Math.random() * 0.35;
        const x2 = clamp(x1 + Math.cos(angle) * len, 0.02, 0.98);
        const y2 = clamp(y1 + Math.sin(angle) * len, 0.02, 0.98);
        const x3 = clamp((x1 + x2) / 2 + (Math.random() - 0.5) * 0.25, 0.02, 0.98);
        const y3 = clamp((y1 + y2) / 2 + (Math.random() - 0.5) * 0.25, 0.02, 0.98);
        creaseSeeds.push({
            threshold: i / 26,
            x1,
            y1,
            x2,
            y2,
            x3,
            y3,
            shade: Math.random() > 0.45 ? "dark" : "light",
        });
    }
}

function resetPaperNoteVisuals() {
    totalAngle = 0;
    crumpleProgress = 0;
    isCircling = false;
    lastAngle = null;
    trailPoints = [];

    paperNote.classList.remove("finishing");
    paperNote.style.transform = "scale(1) rotate(0deg)";
    paperNote.style.borderRadius = "14px";
    paperNote.style.clipPath = "none";
    paperNote.style.background = "#fffaf0";
    paperText.style.transform = "scale(1) skew(0deg, 0deg)";
    paperText.style.opacity = "1";

    crumpleProgressFill.style.width = "0%";
    crumplePercent.textContent = "0%";
}

function prepareCrumpleCanvas() {
    const rect = paperNote.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    crumpleCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
    crumpleCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
    crumpleCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    crumpleCtx.clearRect(0, 0, rect.width, rect.height);
    generateCreaseSeeds();
}

function applyProgressiveWrinkle(progress, wobble = 0) {
    const pct = Math.round(progress * 100);
    crumpleProgressFill.style.width = `${pct}%`;
    crumplePercent.textContent = `${pct}%`;

    const scaleX = 1 - progress * 0.42;
    const scaleY = 1 - progress * 0.26;
    const rot = Math.sin(totalAngle * 2.2) * (3 + progress * 8) + wobble;
    paperNote.style.transform = `scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
    paperNote.style.borderRadius = `${Math.round(14 + progress * 52)}px`;

    const d = progress * 8.5;
    if (progress > 0.04) {
        const poly = [
            `${(d * 0.8).toFixed(1)}% ${(d * 0.6).toFixed(1)}%`,
            `${(32 + d * 0.4).toFixed(1)}% ${(d * 1.1).toFixed(1)}%`,
            `${(68 - d * 0.3).toFixed(1)}% ${(d * 0.4).toFixed(1)}%`,
            `${(100 - d * 0.9).toFixed(1)}% ${(d * 0.9).toFixed(1)}%`,
            `${(100 - d * 0.3).toFixed(1)}% ${(48 + d * 0.5).toFixed(1)}%`,
            `${(100 - d * 1.0).toFixed(1)}% ${(100 - d * 0.8).toFixed(1)}%`,
            `${(64 - d * 0.5).toFixed(1)}% ${(100 - d * 0.3).toFixed(1)}%`,
            `${(30 + d * 0.4).toFixed(1)}% ${(100 - d * 1.0).toFixed(1)}%`,
            `${(d * 0.7).toFixed(1)}% ${(100 - d * 0.5).toFixed(1)}%`,
            `${(d * 1.1).toFixed(1)}% ${(52 - d * 0.4).toFixed(1)}%`,
        ];
        paperNote.style.clipPath = `polygon(${poly.join(", ")})`;
    }

    const shadeAlpha = (progress * 0.22).toFixed(3);
    paperNote.style.background = `radial-gradient(circle at 42% 38%, #fffaf0 15%, rgba(226, 206, 178, ${shadeAlpha}) 68%, rgba(195, 170, 140, ${(progress * 0.38).toFixed(3)}) 100%), #fffaf0`;

    const textScale = 1 - progress * 0.25;
    const textSkew = Math.sin(totalAngle * 1.8) * progress * 9;
    paperText.style.transform = `scale(${textScale.toFixed(3)}) skew(${textSkew.toFixed(1)}deg, ${(textSkew * 0.5).toFixed(1)}deg)`;
    paperText.style.opacity = `${(1 - progress * 0.35).toFixed(2)}`;

    const w = paperNote.offsetWidth;
    const h = paperNote.offsetHeight;
    crumpleCtx.clearRect(0, 0, w, h);

    creaseSeeds.forEach((c) => {
        if (progress < c.threshold) return;
        const strength = clamp((progress - c.threshold) * 3.5, 0, 1);

        crumpleCtx.beginPath();
        crumpleCtx.moveTo(c.x1 * w, c.y1 * h);
        crumpleCtx.lineTo(c.x2 * w, c.y2 * h);
        crumpleCtx.lineTo(c.x3 * w, c.y3 * h);
        crumpleCtx.closePath();
        crumpleCtx.fillStyle =
            c.shade === "dark"
                ? `rgba(166, 138, 108, ${(strength * 0.2).toFixed(3)})`
                : `rgba(255, 255, 255, ${(strength * 0.32).toFixed(3)})`;
        crumpleCtx.fill();

        crumpleCtx.beginPath();
        crumpleCtx.moveTo(c.x1 * w, c.y1 * h);
        crumpleCtx.lineTo(c.x2 * w, c.y2 * h);
        crumpleCtx.strokeStyle = `rgba(148, 120, 92, ${(strength * 0.55).toFixed(3)})`;
        crumpleCtx.lineWidth = 1.4 + strength * 1.2;
        crumpleCtx.stroke();

        crumpleCtx.beginPath();
        crumpleCtx.moveTo(c.x1 * w + 1.2, c.y1 * h + 1.2);
        crumpleCtx.lineTo(c.x2 * w + 1.2, c.y2 * h + 1.2);
        crumpleCtx.strokeStyle = `rgba(255, 252, 244, ${(strength * 0.55).toFixed(3)})`;
        crumpleCtx.lineWidth = 1;
        crumpleCtx.stroke();
    });

    if (trailPoints.length > 1) {
        for (let i = 1; i < trailPoints.length; i++) {
            const alpha = (i / trailPoints.length) * 0.45;
            crumpleCtx.beginPath();
            crumpleCtx.moveTo(trailPoints[i - 1].x, trailPoints[i - 1].y);
            crumpleCtx.lineTo(trailPoints[i].x, trailPoints[i].y);
            crumpleCtx.strokeStyle = `rgba(166, 126, 176, ${alpha.toFixed(3)})`;
            crumpleCtx.lineWidth = 3.5;
            crumpleCtx.lineCap = "round";
            crumpleCtx.stroke();
        }
    }
}

function getLocalPointOnNote(e) {
    const frameRect = paperNoteFrame.getBoundingClientRect();
    const noteRect = paperNote.getBoundingClientRect();
    return {
        cx: e.clientX - (frameRect.left + frameRect.width / 2),
        cy: e.clientY - (frameRect.top + frameRect.height / 2),
        canvasX: ((e.clientX - noteRect.left) / Math.max(1, noteRect.width)) * paperNote.offsetWidth,
        canvasY: ((e.clientY - noteRect.top) / Math.max(1, noteRect.height)) * paperNote.offsetHeight,
    };
}

paperNoteFrame.addEventListener("pointerdown", (e) => {
    if (isSettingTrashHome || phase !== "crumpling") return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    isCircling = true;
    paperNoteFrame.setPointerCapture(e.pointerId);

    const pt = getLocalPointOnNote(e);
    lastAngle = Math.atan2(pt.cy, pt.cx);
    trailPoints = [{ x: pt.canvasX, y: pt.canvasY }];
});

paperNoteFrame.addEventListener("pointermove", (e) => {
    if (!isCircling || phase !== "crumpling") return;

    const pt = getLocalPointOnNote(e);
    const radius = Math.hypot(pt.cx, pt.cy);
    const angle = Math.atan2(pt.cy, pt.cx);

    if (lastAngle !== null && radius > 12) {
        let delta = angle - lastAngle;
        if (delta > Math.PI) delta -= Math.PI * 2;
        if (delta < -Math.PI) delta += Math.PI * 2;
        if (Math.abs(delta) < 1.2) {
            totalAngle += Math.abs(delta);
        }
    }
    lastAngle = angle;

    trailPoints.push({ x: pt.canvasX, y: pt.canvasY });
    if (trailPoints.length > 18) trailPoints.shift();

    const targetAngle = Math.PI * 2 * GAME.crumple_turns_required;
    crumpleProgress = clamp(totalAngle / targetAngle, 0, 1);

    applyProgressiveWrinkle(crumpleProgress, (Math.random() - 0.5) * 3);

    if (crumpleProgress >= 1) {
        finishCrumpling();
    }
});

function stopCircling() {
    isCircling = false;
    lastAngle = null;
    trailPoints = [];
    if (phase === "crumpling") {
        applyProgressiveWrinkle(crumpleProgress, 0);
    }
}

paperNoteFrame.addEventListener("pointerup", stopCircling);
paperNoteFrame.addEventListener("pointercancel", stopCircling);

async function finishCrumpling() {
    if (phase !== "crumpling") return;
    phase = "transition";
    isCircling = false;

    const roomRect = getRoomRect();
    const noteRect = paperNote.getBoundingClientRect();
    const spawnX = noteRect.left - roomRect.left + noteRect.width / 2;
    const spawnY = noteRect.top - roomRect.top + noteRect.height / 2;

    paperNote.classList.add("finishing");

    await wait(360);

    crumpleArea.classList.add("hidden");
    paperStage.classList.add("hidden");

    ballX = clamp(spawnX, 60, roomRect.width - 60);
    ballY = clamp(spawnY, roomRect.height * 0.74, roomRect.height - 92);
    ballAngle = 0;
    ballScale = 1;

    paperBall.classList.remove("hidden", "flying", "dragging", "pop-in");
    updateBallTransform();
    void paperBall.offsetWidth;
    paperBall.classList.add("pop-in");

    phase = "ready";
}

// =========================================================
// 第三部分：自由拖曳投擲與物理飛行（未進球時在空中攔截！）
// =========================================================

paperBall.addEventListener("pointerdown", (e) => {
    if (isSettingTrashHome || phase !== "ready") return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    e.preventDefault();
    isDraggingBall = true;
    paperBall.setPointerCapture(e.pointerId);
    paperBall.classList.remove("pop-in");
    paperBall.classList.add("dragging");

    const roomRect = getRoomRect();
    ballX = clamp(e.clientX - roomRect.left, 28, roomRect.width - 28);
    ballY = clamp(e.clientY - roomRect.top, 28, roomRect.height - 28);
    ballScale = 1.06;
    updateBallTransform();

    pointerSamples = [{ x: ballX, y: ballY, t: performance.now() }];
});

paperBall.addEventListener("pointermove", (e) => {
    if (!isDraggingBall || phase !== "ready") return;
    e.preventDefault();

    const roomRect = getRoomRect();
    const nextX = clamp(e.clientX - roomRect.left, 24, roomRect.width - 24);
    const nextY = clamp(e.clientY - roomRect.top, 24, roomRect.height - 24);
    const dx = nextX - ballX;

    ballX = nextX;
    ballY = nextY;
    ballAngle += dx * 0.45;
    updateBallTransform();

    const now = performance.now();
    pointerSamples.push({ x: ballX, y: ballY, t: now });
    while (pointerSamples.length > 2 && now - pointerSamples[0].t > 95) {
        pointerSamples.shift();
    }
});

function handleBallRelease() {
    if (!isDraggingBall || phase !== "ready") return;

    isDraggingBall = false;
    paperBall.classList.remove("dragging");
    ballScale = 1;
    updateBallTransform();

    const now = performance.now();
    const recent = pointerSamples.filter((p) => now - p.t <= 120);
    if (recent.length < 2) {
        return;
    }

    const first = recent[0];
    const last = recent[recent.length - 1];
    const dt = Math.max(16, last.t - first.t);

    let vx = ((last.x - first.x) / dt) * 1.18;
    let vy = ((last.y - first.y) / dt) * 1.18;

    const speed = Math.hypot(vx, vy);
    if (speed < GAME.min_throw_speed) {
        return;
    }

    if (speed > GAME.max_throw_speed) {
        vx = (vx / speed) * GAME.max_throw_speed;
        vy = (vy / speed) * GAME.max_throw_speed;
    }

    phase = "flying";
    paperBall.classList.add("flying");

    launchBallPhysics(vx, vy);
}

paperBall.addEventListener("pointerup", handleBallRelease);
paperBall.addEventListener("pointercancel", () => {
    if (!isDraggingBall) return;
    isDraggingBall = false;
    paperBall.classList.remove("dragging");
    ballScale = 1;
    updateBallTransform();
});

function isPointInTrashOpening(x, y, trash) {
    return (
        x >= trash.left + trash.width * 0.08 &&
        x <= trash.right - trash.width * 0.08 &&
        y >= trash.top - 10 &&
        y <= trash.top + trash.height * 0.45
    );
}

function willBallHitTrashSoon(x, y, vx, vy, roomRect) {
    const trash = getTrashInfoInRoom();
    let sx = x;
    let sy = y;
    let svx = vx;
    let svy = vy;
    const stepDt = 16;

    for (let i = 0; i < 65; i++) {
        sx += svx * stepDt;
        sy += svy * stepDt;
        svy += GAME.gravity * stepDt;
        svx *= GAME.air_drag;

        if (sx < 30) {
            sx = 30;
            svx = Math.abs(svx) * 0.55;
        } else if (sx > roomRect.width - 30) {
            sx = roomRect.width - 30;
            svx = -Math.abs(svx) * 0.55;
        }
        if (sy < 32) {
            sy = 32;
            svy = Math.abs(svy) * 0.35;
        }

        if (isPointInTrashOpening(sx, sy, trash)) {
            return true;
        }
        if (sy > trash.bottom + 24) {
            return false;
        }
    }
    return false;
}

function launchBallPhysics(startVx, startVy) {
    const roomRect = getRoomRect();
    let vx = startVx;
    let vy = startVy;
    let lastTime = performance.now();
    let elapsed = 0;

    function step(now) {
        const dt = Math.min(now - lastTime, 32);
        lastTime = now;
        elapsed += dt;

        ballX += vx * dt;
        ballY += vy * dt;
        vy += GAME.gravity * dt;
        vx *= Math.pow(GAME.air_drag, dt / 16);
        ballAngle += (vx * 22 + 4) * (dt / 16);

        const heightRatio = clamp(1 - ballY / roomRect.height, 0, 1);
        ballScale = clamp(1.02 - heightRatio * 0.28, 0.72, 1.0);

        if (ballX < 30) {
            ballX = 30;
            vx = Math.abs(vx) * 0.55;
        } else if (ballX > roomRect.width - 30) {
            ballX = roomRect.width - 30;
            vx = -Math.abs(vx) * 0.55;
        }
        if (ballY < 32) {
            ballY = 32;
            vy = Math.abs(vy) * 0.35;
        }

        updateBallTransform();

        const trash = getTrashInfoInRoom();
        const floor = getFloorBounds();

        // 1) 直接命中垃圾桶口！（倒下的垃圾桶無法接球）
        if (!trashIsTipped && isPointInTrashOpening(ballX, ballY, trash) && (vy > -0.2 || elapsed > 140)) {
            animateBallIntoTrash("direct", false);
            return;
        }

        // 2) 若貓咪正被關在垃圾桶裡（或正在爬出來），投歪了貓咪不會出來空中攔截，紙團會直接落地結束這球！
        if (catInTrash || catEscapingTrash || trashIsTipped) {
            const missFloorY = clamp(floor.minStandingY + 12, roomRect.height * 0.55, roomRect.height - 96);
            if ((vy > 0 && ballY >= missFloorY && elapsed > 180) || elapsed > 2000) {
                ballY = missFloorY;
                updateBallTransform();
                finishMissedWhileCatTrapped();
                return;
            }
            activeRafId = requestAnimationFrame(step);
            return;
        }

        // 3) 正常狀態：空中攔截判定（保證紙團還沒落地就由貓咪跳起攔截）
        const midairFloorLimit = Math.min(roomRect.height - 110, Math.max(floor.minStandingY - 12, roomRect.height * 0.52));
        const fallingAndClearlyMissing =
            vy > 0.05 &&
            elapsed > 150 &&
            ballY >= Math.min(trash.top + 8, roomRect.height * 0.44) &&
            !willBallHitTrashSoon(ballX, ballY, vx, vy, roomRect);

        const aboutToHitFloor = vy > 0 && ballY >= midairFloorLimit && !willBallHitTrashSoon(ballX, ballY, vx, vy, roomRect);
        const flyingTooLong = elapsed > 1650 && !willBallHitTrashSoon(ballX, ballY, vx, vy, roomRect);

        if (fallingAndClearlyMissing || aboutToHitFloor || flyingTooLong) {
            if (catPushingTrash) {
                pushAbortRequested = true;
            }
            startCatMidairIntercept(vx, vy);
            return;
        }

        activeRafId = requestAnimationFrame(step);
    }

    activeRafId = requestAnimationFrame(step);
}

function finishMissedWhileCatTrapped() {
    paperBall.classList.remove("flying");
    paperBall.classList.add("hidden");
    speakTrashLine("trash_miss_throw", 2400);
    showAfterThrowUI("沒丟中！但貓咪掉進垃圾桶裡出不來，沒辦法出來幫你救援啦…快多戳幾下垃圾桶把牠救出來吧！");
}

// =========================================================
// 第四部分：貓咪空中攔截 + 追逐垃圾桶（離地會跳起來灌籃！）
// =========================================================

async function startCatMidairIntercept(ballVx, ballVy) {
    phase = "cat_rescue";
    catBusy = true;
    catPushingTrash = false;
    cancelCatFall();
    clearTimeout(catIdleTimer);

    // 若使用者剛好正在抓著貓咪，先溫柔放開讓貓咪去救球
    if (isDraggingCat) {
        isDraggingCat = false;
        catPointerDown = false;
        stopCatDragSpringLoop();
        catCharacter.classList.remove("is-dragging-cat");
    }

    const roomRect = getRoomRect();
    const floor = getFloorBounds();

    if (!catHasAppeared) {
        catHasAppeared = true;
        const spawnX = ballX > roomRect.width * 0.5 ? roomRect.width + 65 : -65;
        setCatPosition(spawnX, floor.minStandingY + 8, true);
        catCharacter.classList.remove("cat-hidden");
    }

    setCatExpression("wow");
    speakRandomCatGroup("intercept", 1400, "intercept_1");

    const startCatX = catX;
    const startCatY = catY;
    const leapDuration = 290;
    const leapStart = performance.now();

    catCharacter.classList.add("no-transition", "is-leaping");
    if (ballX < startCatX) {
        catCharacter.classList.add("face-left");
    } else {
        catCharacter.classList.remove("face-left");
    }

    const maxAirY = Math.min(roomRect.height - 105, Math.max(floor.floorTop - 16, roomRect.height * 0.48));

    await new Promise((resolve) => {
        let lastFrame = leapStart;
        function animateLeap(now) {
            const dt = Math.min(now - lastFrame, 32);
            lastFrame = now;
            const t = clamp((now - leapStart) / leapDuration, 0, 1);

            ballX = clamp(ballX + ballVx * dt * 0.16, 44, roomRect.width - 44);
            ballY = clamp(ballY + ballVy * dt * 0.14, 58, maxAirY);
            ballAngle += 6;
            updateBallTransform();

            const ease = 1 - Math.pow(1 - t, 2);
            const targetInterceptX = clamp(ballX + (ballX < trashX ? -34 : 34), 56, roomRect.width - 56);
            const targetInterceptY = ballY + 46;
            const arcLift = Math.sin(t * Math.PI) * 75;

            setCatFramePosition(
                startCatX + (targetInterceptX - startCatX) * ease,
                startCatY + (targetInterceptY - startCatY) * ease - arcLift
            );

            if (t < 1) {
                requestAnimationFrame(animateLeap);
            } else {
                resolve();
            }
        }
        requestAnimationFrame(animateLeap);
    });

    spawnMidairBurst(ballX, ballY);
    catCharacter.classList.remove("is-leaping");
    setCatExpression("handup");
    speakCatLine("intercept_catch", 900);

    await wait(240);

    if (isDraggingTrash || trashHoldTimer) {
        await transitionToChaseFromMidair();
        return;
    }

    if (trashX < catX) {
        catCharacter.classList.add("face-left");
    } else {
        catCharacter.classList.remove("face-left");
    }

    setCatExpression("handup");
    catCharacter.classList.add("is-swatting");
    speakCatLine("intercept_swat", 1200);

    const initialTrash = getTrashInfoInRoom();
    const swatSuccess = await animateMidairSwatToTrash(initialTrash.centerX, initialTrash.mouthY);

    catCharacter.classList.remove("is-swatting");

    if (!swatSuccess) {
        await transitionToChaseFromMidair();
        return;
    }

    const result = await animateBallIntoTrash("cat_assist", false);
    await finishCatRescueToIdle(result);
}

function animateMidairSwatToTrash(targetX, targetY) {
    return new Promise((resolve) => {
        const startBallX = ballX;
        const startBallY = ballY;
        const startCatY = catY;
        const floor = getFloorBounds();
        const landFloorY = floor.minStandingY + 8;
        const peakY = Math.min(startBallY, targetY) - 105;
        const duration = 620;
        const startTime = performance.now();

        function frame(now) {
            const t = clamp((now - startTime) / duration, 0, 1);
            const inv = 1 - t;

            const ctrlX = (startBallX + targetX) / 2;
            ballX = inv * inv * startBallX + 2 * inv * t * ctrlX + t * t * targetX;
            ballY = inv * inv * startBallY + 2 * inv * t * peakY + t * t * targetY;
            ballAngle += 18;
            ballScale = 0.78 - t * 0.1;
            updateBallTransform();

            const landEase = t * t;
            setCatFramePosition(catX, startCatY + (landFloorY - startCatY) * landEase);

            const liveTrash = getTrashInfoInRoom();
            if (t > 0.35 && isPointInTrashOpening(ballX, ballY, liveTrash)) {
                resolve(true);
                return;
            }

            if (t < 1) {
                requestAnimationFrame(frame);
            } else {
                const finalDist = Math.hypot(liveTrash.centerX - ballX, liveTrash.mouthY - ballY);
                resolve(finalDist <= 62 && !isDraggingTrash);
            }
        }

        requestAnimationFrame(frame);
    });
}

async function transitionToChaseFromMidair() {
    const floor = getFloorBounds();
    const targetGroundY = clamp(trashY, floor.minStandingY + 6, floor.maxStandingY);
    const startCatY = catY;
    const startBallY = ballY;
    const dropStart = performance.now();
    const dropDuration = 220;

    setCatExpression("wow");
    speakCatLine("chase_start", 1400);

    await new Promise((resolve) => {
        function drop(now) {
            const t = clamp((now - dropStart) / dropDuration, 0, 1);
            setCatFramePosition(catX, startCatY + (targetGroundY - startCatY) * t);
            ballY = startBallY + (targetGroundY - 26 - startBallY) * t;
            updateBallTransform();
            if (t < 1) {
                requestAnimationFrame(drop);
            } else {
                resolve();
            }
        }
        requestAnimationFrame(drop);
    });

    await runCatChaseTrashLoop();
}

/**
 * 核心追逐迴圈：
 * - 垃圾桶在地板上：貓咪在地板上踢著紙團狂追
 * - 垃圾桶被拉離地板在空中：貓咪跑到底下後會「跳起來」試圖把紙團灌進去！
 */
async function runCatChaseTrashLoop() {
    catCharacter.classList.add("no-transition", "is-running");
    let lastTime = performance.now();
    let kickPhase = 0;
    let lastLineTime = performance.now();

    let isJumping = false;
    let jumpVy = 0;
    let jumpCooldown = 0;
    let jumpFloorY = getFloorBounds().minStandingY + 6;
    const jumpGravity = 0.0024;

    const chaseOutcome = await new Promise((resolve) => {
        function chaseFrame(now) {
            const dt = Math.min(now - lastTime, 32);
            lastTime = now;

            const roomRect = getRoomRect();
            const floor = getFloorBounds();
            const liveTrash = getTrashInfoInRoom();

            // 判斷垃圾桶目前是不是被拉離地板懸空在上面
            const trashIsOffFloor = trashY < floor.minStandingY - 6;
            const groundTargetY = clamp(trashY, floor.minStandingY + 6, floor.maxStandingY);

            const dx = trashX - catX;
            const absDx = Math.abs(dx);

            if (dx < -4) {
                catCharacter.classList.add("face-left");
            } else if (dx > 4) {
                catCharacter.classList.remove("face-left");
            }

            const speedPxPerSec = Math.max(GAME.cat_chase_speed, roomRect.width * 0.27);
            const stepDist = (speedPxPerSec * dt) / 1000;

            if (!isJumping) {
                // ===== 地面奔跑踢紙團 =====
                catCharacter.classList.add("is-running");
                catCharacter.classList.remove("is-leaping");
                jumpCooldown = Math.max(0, jumpCooldown - dt);

                const dy = groundTargetY - catY;
                const floorDist = Math.hypot(dx, dy);
                const ux = floorDist > 0.001 ? dx / floorDist : 1;
                const uy = floorDist > 0.001 ? dy / floorDist : 0;

                if (floorDist > 1) {
                    const move = Math.min(stepDist, floorDist);
                    setCatFramePosition(catX + ux * move, catY + uy * move);
                }

                // 紙團在貓咪腳前上下彈跳滾動
                kickPhase += dt * 0.016;
                const kickBounce = Math.abs(Math.sin(kickPhase)) * 28;
                ballX = clamp(catX + ux * 42, 24, roomRect.width - 24);
                ballY = clamp(catY - 24 + uy * 14 - kickBounce, 36, roomRect.height - 26);
                ballAngle += (ux >= 0 ? 1 : -1) * dt * 0.6;
                ballScale = 0.76;
                updateBallTransform();

                catImage.src = Math.sin(kickPhase) > 0.65 ? CAT_SPRITES.handup : CAT_SPRITES.wow;

                if (now - lastLineTime > 1650) {
                    lastLineTime = now;
                    speakRandomCatGroup("chase", 1500, "chase_1");
                }

                if (!trashIsOffFloor) {
                    // 垃圾桶在地板上：追到就放進去（依垃圾桶實際寬度自動調整距離）
                    const catchDist = Math.max(66, liveTrash.width * 0.52);
                    if (floorDist <= catchDist && (!isDraggingTrash || trashMoveSpeed < 0.25)) {
                        resolve({ caughtInMidair: false });
                        return;
                    }
                } else {
                    // 垃圾桶被拉到空中脫離地板：跑到底下就「跳起來」！
                    if (absDx <= Math.max(80, liveTrash.width * 0.58) && Math.abs(catY - groundTargetY) <= 28 && jumpCooldown <= 0) {
                        const heightNeeded = clamp(groundTargetY - trashY + 68, 110, roomRect.height * 0.74);
                        jumpVy = -Math.sqrt(2 * jumpGravity * heightNeeded);
                        jumpFloorY = groundTargetY;
                        isJumping = true;

                        catCharacter.classList.remove("is-running");
                        catCharacter.classList.add("is-leaping");
                        setCatExpression("handup");
                        speakRandomCatGroup("jump_chase", 1350, "jump_1");
                    }
                }
            } else {
                // ===== 跳躍到空中追懸空垃圾桶 =====
                jumpVy += jumpGravity * dt;

                // 空中仍可稍微往垃圾桶水平靠近
                const airHorizStep = Math.min(stepDist * 0.68, absDx);
                const nextCatX = catX + (dx >= 0 ? airHorizStep : -airHorizStep);
                const nextCatY = clamp(catY + jumpVy * dt, 78, jumpFloorY);
                setCatFramePosition(nextCatX, nextCatY);

                // 貓咪高舉紙團一起跳起來
                ballX = clamp(catX + (dx >= 0 ? 28 : -28), 24, roomRect.width - 24);
                ballY = clamp(catY - 62, 28, roomRect.height - 28);
                ballAngle += 16;
                ballScale = 0.76;
                updateBallTransform();
                catImage.src = CAT_SPRITES.handup;

                // 檢查跳起來的高度與距離是否搆到懸空的垃圾桶
                const airCatchDist = Math.hypot(liveTrash.centerX - catX, liveTrash.mouthY + 34 - catY);
                if (airCatchDist <= Math.max(84, liveTrash.width * 0.58) && (!isDraggingTrash || trashMoveSpeed < 0.30)) {
                    resolve({ caughtInMidair: true });
                    return;
                }

                // 如果沒搆到（玩家又拉高或甩開了），落地後再跑過去重跳！
                if (jumpVy > 0 && nextCatY >= groundTargetY) {
                    setCatFramePosition(nextCatX, groundTargetY);
                    isJumping = false;
                    jumpCooldown = 190;
                    catCharacter.classList.remove("is-leaping");
                    triggerCatLandSquish();
                    setCatExpression("wow");
                    speakCatLine("jump_miss", 1000);
                    lastLineTime = now;
                }
            }

            requestAnimationFrame(chaseFrame);
        }

        requestAnimationFrame(chaseFrame);
    });

    // 追到了（在地板或跳起來搆到了）！立刻灌進垃圾桶！
    catCharacter.classList.remove("is-running", "is-leaping");
    setCatExpression("handup");
    catCharacter.classList.add("is-swatting");
    speakCatLine(chaseOutcome.caughtInMidair ? "chase_dunk" : "chase_caught", 1500);

    const startBallX = ballX;
    const startBallY = ballY;
    const dunkDuration = 260;
    const dunkStart = performance.now();

    await new Promise((resolve) => {
        function dunk(now) {
            const t = clamp((now - dunkStart) / dunkDuration, 0, 1);
            const liveTrash = getTrashInfoInRoom();
            const inv = 1 - t;
            const ctrlX = (startBallX + liveTrash.centerX) / 2;
            const ctrlY = Math.min(startBallY, liveTrash.mouthY) - 55;

            ballX = inv * inv * startBallX + 2 * inv * t * ctrlX + t * t * liveTrash.centerX;
            ballY = inv * inv * startBallY + 2 * inv * t * ctrlY + t * t * liveTrash.mouthY;
            ballAngle += 18;
            ballScale = 0.76 - t * 0.14;
            updateBallTransform();

            if (t < 1) {
                requestAnimationFrame(dunk);
            } else {
                resolve();
            }
        }
        requestAnimationFrame(dunk);
    });

    catCharacter.classList.remove("is-swatting");

    const result = await animateBallIntoTrash("cat_assist", true);

    // 如果是跳在空中完成灌籃，讓貓咪用重力安全落回地板再待機
    const floor = getFloorBounds();
    if (chaseOutcome.caughtInMidair || catY < floor.minStandingY) {
        await dropCatToFloor(floor.minStandingY + 6, true);
    }

    await finishCatRescueToIdle(result);
}

// 紙團進桶收尾動畫
async function animateBallIntoTrash(hitType, wasChased = false) {
    const startX = ballX;
    const startY = ballY;
    const startScale = ballScale;
    const duration = 190;
    const startTime = performance.now();

    await new Promise((resolve) => {
        function drop(now) {
            const t = clamp((now - startTime) / duration, 0, 1);
            const trash = getTrashInfoInRoom();
            ballX = startX + (trash.centerX - startX) * t;
            ballY = startY + (trash.mouthY + 14 - startY) * t;
            ballScale = startScale * (1 - t * 0.72);
            ballAngle += 14;
            updateBallTransform();
            if (t < 1) {
                requestAnimationFrame(drop);
            } else {
                resolve();
            }
        }
        requestAnimationFrame(drop);
    });

    paperBall.classList.add("hidden");
    paperBall.classList.remove("flying");

    trashBin.classList.remove("success");
    void trashBin.offsetWidth;
    trashBin.classList.add("success");
    spawnTrashSparkles();

    const result = await reportThrowToPython(hitType, wasChased);

    if (hitType === "direct") {
        if (catInTrash) {
            speakTrashLine("trash_hit_inside", 2200);
        } else if (catHasAppeared && !catBusy) {
            setCatExpression("eyeclose", 2200);
            speakCatLine(result.cat_line_id || "direct_1", 2200);
            triggerCatWiggle();
        }
        showAfterThrowUI(result.message);
    }

    return result;
}

async function finishCatRescueToIdle(result) {
    setCatExpression("eyeclose");
    speakCatLine(result.cat_line_id || "assist_1", 2300);
    await wait(480);

    const idlePos = getCatIdlePosition();
    catCharacter.classList.remove("no-transition");
    if (idlePos.x < catX) {
        catCharacter.classList.add("face-left");
    } else {
        catCharacter.classList.remove("face-left");
    }

    catCharacter.classList.add("is-hopping");
    setCatPosition(idlePos.x, idlePos.y, false);
    await wait(540);
    catCharacter.classList.remove("is-hopping", "face-left");

    setCatExpression("front");
    catBusy = false;

    syncHintBubbles();
    scheduleNextIdleAction();
    showAfterThrowUI(result.message);
}

// =========================================================
// 第五部分：開始寫下一張紙條時，貓咪把移走的垃圾桶推回原位
// =========================================================

async function catPushTrashBackToDefault() {
    if (!trashHasMoved || catPushingTrash || isDraggingTrash || catInTrash || trashIsTipped) return;

    // 若垃圾桶剛好還在空中掉落，先等它落地再推
    let waitTries = 0;
    while (isTrashFalling && waitTries < 30) {
        await wait(50);
        waitTries += 1;
    }
    if (!trashHasMoved || isDraggingTrash) return;

    catPushingTrash = true;
    catBusy = true;
    pushAbortRequested = false;
    clearTimeout(catIdleTimer);

    const roomRect = getRoomRect();
    const defPos = getDefaultTrashPosition();
    const floor = getFloorBounds();

    if (!catHasAppeared) {
        catHasAppeared = true;
        setCatPosition(roomRect.width + 65, defPos.y, true);
        catCharacter.classList.remove("cat-hidden");
        await wait(30);
    }

    const initDx = defPos.x - trashX;
    const initDy = defPos.y - trashY;
    const initDist = Math.hypot(initDx, initDy);
    if (initDist < 10) {
        applyTrashPosition(defPos.x, defPos.y);
        trashHasMoved = false;
        catPushingTrash = false;
        catBusy = false;
        return;
    }

    const binW = trashBin.offsetWidth || 135;
    const pushGap = Math.max(58, binW * 0.54);
    const pushUx = initDx / initDist;
    const pushUy = initDy / initDist;
    const standX = clamp(trashX - pushUx * pushGap, 48, roomRect.width - 48);
    const standY = clamp(trashY - pushUy * 18, floor.minStandingY, floor.maxStandingY);

    setCatExpression("wow");
    speakCatLine("push_start", 1400);

    catCharacter.classList.remove("no-transition");
    if (standX < catX) {
        catCharacter.classList.add("face-left");
    } else {
        catCharacter.classList.remove("face-left");
    }

    catCharacter.classList.add("is-hopping");
    setCatPosition(standX, standY, false);
    await wait(540);
    catCharacter.classList.remove("is-hopping");

    if (pushAbortRequested || isDraggingTrash || isDraggingCat) {
        abortTrashPush();
        return;
    }

    catCharacter.classList.add("no-transition", "is-pushing");
    trashArea.classList.add("is-being-pushed");
    setCatExpression("handup");
    speakRandomCatGroup("push_back", 2200, "push_1");

    let lastTime = performance.now();
    let aborted = false;

    await new Promise((resolve) => {
        function pushFrame(now) {
            if (pushAbortRequested || isDraggingTrash || isDraggingCat) {
                aborted = true;
                resolve();
                return;
            }

            const dt = Math.min(now - lastTime, 32);
            lastTime = now;

            const targetDef = getDefaultTrashPosition();
            const dx = targetDef.x - trashX;
            const dy = targetDef.y - trashY;
            const dist = Math.hypot(dx, dy);

            if (dist <= 3) {
                applyTrashPosition(targetDef.x, targetDef.y);
                resolve();
                return;
            }

            const ux = dx / dist;
            const uy = dy / dist;
            const step = Math.min((GAME.cat_push_speed * dt) / 1000, dist);

            applyTrashPosition(trashX + ux * step, trashY + uy * step);

            if (ux < -0.1) {
                catCharacter.classList.add("face-left");
            } else if (ux > 0.1) {
                catCharacter.classList.remove("face-left");
            }
            const curRoom = getRoomRect();
            const curFloor = getFloorBounds();
            setCatFramePosition(
                clamp(trashX - ux * pushGap, 44, curRoom.width - 44),
                clamp(trashY - uy * 16 + 2, curFloor.minStandingY, curFloor.maxStandingY)
            );

            requestAnimationFrame(pushFrame);
        }

        requestAnimationFrame(pushFrame);
    });

    catCharacter.classList.remove("is-pushing", "no-transition");
    trashArea.classList.remove("is-being-pushed");

    if (aborted) {
        abortTrashPush();
        return;
    }

    trashHasMoved = false;
    catPushingTrash = false;

    setCatExpression("eyeclose");
    speakCatLine("push_done", 2000);
    await wait(450);

    if (phase !== "cat_rescue" && !isDraggingCat) {
        const idlePos = getCatIdlePosition();
        if (idlePos.x < catX) {
            catCharacter.classList.add("face-left");
        } else {
            catCharacter.classList.remove("face-left");
        }
        catCharacter.classList.add("is-hopping");
        setCatPosition(idlePos.x, idlePos.y, false);
        await wait(520);
        catCharacter.classList.remove("is-hopping", "face-left");
        setCatExpression("front");
        catBusy = false;
        syncHintBubbles();
        scheduleNextIdleAction();
    }
}

function abortTrashPush() {
    catPushingTrash = false;
    pushAbortRequested = false;
    catCharacter.classList.remove("is-pushing", "is-hopping", "no-transition");
    trashArea.classList.remove("is-being-pushed");

    if (phase !== "cat_rescue" && !isDraggingCat) {
        catBusy = false;
        setCatExpression("wow", 1500);
        speakCatLine("push_abort", 1500);
        syncHintBubbles();
        scheduleNextIdleAction();
    }
}

// =========================================================
// 第六部分：貓咪待機呼吸、被戳放大與額外待機小動作
// =========================================================

function triggerCatWiggle() {
    catCharacter.classList.remove("is-idle-wiggle");
    void catCharacter.offsetWidth;
    catCharacter.classList.add("is-idle-wiggle");
    setTimeout(() => {
        catCharacter.classList.remove("is-idle-wiggle");
    }, 920);
}

async function handleCatPoke() {
    if (!catHasAppeared || catBusy || isDraggingCat) return;

    dismissHint("cat_interact");
    catCharacter.classList.remove("is-poked");
    void catCharacter.offsetWidth;
    catCharacter.classList.add("is-poked");
    spawnCatHearts();

    setTimeout(() => {
        catCharacter.classList.remove("is-poked");
    }, 500);

    const reaction = await requestCatReactionFromPython("poke");
    if (!catBusy && !isDraggingCat) {
        setCatExpression(reaction.expression || "eyeclose", 1900);
        speakCatLine(reaction.line_id || "poke_comfy", 1900);
    }
}

function scheduleNextIdleAction() {
    clearTimeout(catIdleTimer);
    if (!catHasAppeared) return;

    const delay = 4500 + Math.random() * 3500;
    catIdleTimer = setTimeout(async () => {
        if (!catHasAppeared || catBusy || isDraggingCat) {
            scheduleNextIdleAction();
            return;
        }

        const roll = Math.random();
        if (roll < 0.32) {
            setCatExpression("eyeclose");
            await wait(160);
            if (!catBusy && !isDraggingCat) setCatExpression("front");
            await wait(160);
            if (!catBusy && !isDraggingCat) setCatExpression("eyeclose");
            await wait(180);
            if (!catBusy && !isDraggingCat) setCatExpression("front");
        } else if (roll < 0.62) {
            setCatExpression("handup", 1300);
            triggerCatWiggle();
            speakCatLine("idle_greet", 1300);
        } else if (roll < 0.84) {
            const thought = await requestCatReactionFromPython("idle");
            if (!catBusy && !isDraggingCat) {
                setCatExpression(thought.expression || "eyeclose", 1800);
                speakCatLine(thought.line_id || "idle_purr", 1800);
            }
        } else {
            setCatExpression("wow", 1000);
            catCharacter.classList.remove("is-poked");
            void catCharacter.offsetWidth;
            catCharacter.classList.add("is-poked");
            speakCatLine("idle_hum", 1000);
            setTimeout(() => catCharacter.classList.remove("is-poked"), 500);
        }

        scheduleNextIdleAction();
    }, delay);
}

// 視窗縮放 / 旋轉螢幕時，依據最新地板線同步調整垃圾桶與貓咪位置
window.addEventListener("resize", () => {
    const roomRect = getRoomRect();
    const floor = getFloorBounds();

    if (!trashHasMoved && !isDraggingTrash && !catPushingTrash && !isTrashFalling) {
        const defPos = getDefaultTrashPosition();
        applyTrashPosition(defPos.x, defPos.y);
    } else if (!isDraggingTrash && !isTrashFalling) {
        const binW = trashBin.offsetWidth || 96;
        applyTrashPosition(
            clamp(trashX, binW * 0.55, roomRect.width - binW * 0.55),
            clamp(trashY, floor.minStandingY, floor.maxStandingY)
        );
    }

    if (catHasAppeared && !catBusy && !isDraggingCat && !isCatFalling && !catInTrash) {
        setCatPosition(
            clamp(catX, 56, roomRect.width - 56),
            clamp(catY, floor.minStandingY + 4, floor.maxStandingY),
            true
        );
    }

    if (phase === "crumpling") {
        prepareCrumpleCanvas();
        applyProgressiveWrinkle(crumpleProgress, 0);
    }
});

// =========================================================
// 第七部分：投完後顯示「再寫一張」按鈕並重複流程
// =========================================================

function showAfterThrowUI(text) {
    phase = "done";
    resultText.textContent = text;
    afterThrowArea.classList.remove("hidden");
}

function resetForNewNote() {
    if (isSettingTrashHome) return;
    if (activeRafId) {
        cancelAnimationFrame(activeRafId);
        activeRafId = null;
    }

    currentNoteNumber += 1;
    phase = "writing";
    shouldReturnTrashOnNextNote = trashHasMoved;
    worryInput.value = "";
    paperText.textContent = "";

    afterThrowArea.classList.add("hidden");
    paperBall.classList.add("hidden");
    paperBall.classList.remove("flying", "dragging", "pop-in");

    paperStage.classList.remove("hidden");
    crumpleArea.classList.add("hidden");
    writeArea.classList.remove("hidden");

    resetPaperNoteVisuals();
    syncHintBubbles();

    worryInput.focus();
}

writeAgainBtn.addEventListener("click", resetForNewNote);
syncHintBubbles();
