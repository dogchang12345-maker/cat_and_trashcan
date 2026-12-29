# 如果出現找不到 flask 的錯誤，請在 VS Code 終端機輸入：
# python -m pip install flask

from datetime import datetime
import json
from pathlib import Path
import random
from flask import Flask, jsonify, render_template, request

# 建立 Flask 網頁應用程式
app = Flask(__name__)

# 資料儲存路徑（只記錄次數統計與版面設定，不保存私人煩惱文字）
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
STATS_FILE = DATA_DIR / "stats.json"
SETTINGS_FILE = DATA_DIR / "settings.json"
COLLECTION_FILE = DATA_DIR / "collection.json"

# 遊戲核心參數設定（由 Python 統一管理並傳給前端）
# ★ 預設值（網頁右上角「⚙️ 設定」調整後會自動存到 data/settings.json）
GAME_CONFIG = {
    # 垃圾桶與貓咪預設縮放倍率
    "trash_scale": 1.5,
    "cat_scale": 1.0,
    # 背景圖地板判定比例（對應 bedroom.png 的牆角線位置）
    "floor_from_bottom_ratio": 0.385,
    # 垃圾桶預設位置（若尚未透過網頁按鈕自訂初始位，會用這裡的預設值）
    "default_trash_x_percent": 48,
    "desktop_trash_wall_offset_px": 78,
    "mobile_trash_wall_offset_px": 34,
    # 長按幾毫秒可以開始拖曳垃圾桶
    "trash_long_press_ms": 240,
    # 需要畫幾圈才能把紙條完全揉成紙團
    "crumple_turns_required": 2.2,
    # 物理重力（紙團投擲 / 垃圾桶與貓咪空中掉落）
    "gravity": 0.0023,
    "object_drop_gravity": 0.0032,
    "max_throw_speed": 1.45,
    "min_throw_speed": 0.16,
    "air_drag": 0.996,
    # 貓咪追垃圾桶與推回原位的速度參數
    "cat_chase_speed": 245,
    "cat_push_speed": 145,
}

# 貓咪台詞圖鑑總表：平常遊玩時只顯示喵語（meow），收錄後可在圖鑑中對照人話意思（meaning）
CAT_LINE_CATEGORIES = [
    {"id": "poke", "label": "🐾 摸摸戳戳", "hint": "輕點房間裡的貓咪互動"},
    {"id": "idle", "label": "☀️ 悠閒待機", "hint": "讓貓咪在房間裡自由發呆"},
    {"id": "throw", "label": "🎯 投球救援", "hint": "把紙團投向垃圾桶（投中或投歪）"},
    {"id": "chase", "label": "🏀 追垃圾桶", "hint": "貓咪救球時拖走或舉高垃圾桶"},
    {"id": "push", "label": "💪 桶子歸位", "hint": "移動垃圾桶後開始寫下一張紙條"},
    {"id": "drag", "label": "🧸 抓起來玩", "hint": "拖曳貓咪晃動或從空中鬆手"},
    {"id": "trash_easter_egg", "label": "🗑️ 桶中冒險", "hint": "把貓咪拖進垃圾桶，再連戳垃圾桶救牠"},
]

CAT_LINES_CATALOG = [
    # 1. 摸摸與戳戳
    {"id": "poke_comfy", "category": "poke", "expression": "eyeclose", "meow": "喵～呼嚕喵喵～♡", "meaning": "呼嚕呼嚕～摸摸 ♡"},
    {"id": "poke_shock", "category": "poke", "expression": "wow", "meow": "喵！？", "meaning": "喵！？"},
    {"id": "poke_highfive", "category": "poke", "expression": "handup", "meow": "喵！喵喵～喵喵喵～", "meaning": "擊掌！"},
    {"id": "poke_comfort", "category": "poke", "expression": "eyeclose", "meow": "喵嗚～喵喵喵～", "meaning": "一起玩～一起玩～"},
    {"id": "poke_curious", "category": "poke", "expression": "wow", "meow": "喵嗚？喵喵、喵喵？", "meaning": "亮晶晶？垃圾、喜歡？"},
    {"id": "poke_company", "category": "poke", "expression": "handup", "meow": "喵～喵喵喵！🐾", "meaning": "在這裡呦 🐾"},

    # 2. 悠閒待機
    {"id": "idle_purr", "category": "idle", "expression": "eyeclose", "meow": "喵嚕嚕…", "meaning": "呼嚕嚕…"},
    {"id": "idle_greet", "category": "idle", "expression": "handup", "meow": "喵～～", "meaning": "看我嘛～"},
    {"id": "idle_hum", "category": "idle", "expression": "wow", "meow": "喵♪ 喵喵♪", "meaning": "(五音不全的小曲) ♪"},
    {"id": "idle_sun", "category": "idle", "expression": "eyeclose", "meow": "喵…喵嗚……", "meaning": "太陽…暖呼呼的…"},

    # 3. 投球與空中救援
    {"id": "direct_1", "category": "throw", "expression": "eyeclose", "meow": "喵喵！✨", "meaning": "耶！✨"},
    {"id": "direct_2", "category": "throw", "expression": "eyeclose", "meow": "喵喵～喵喵～", "meaning": "好～厲害～"},
    {"id": "direct_3", "category": "throw", "expression": "handup", "meow": "喵！喵！喵！", "meaning": "進！去！啦！"},
    {"id": "intercept_1", "category": "throw", "expression": "wow", "meow": "喵！！喵喵喵！", "meaning": "我！！讓我來！"},
    {"id": "intercept_2", "category": "throw", "expression": "wow", "meow": "喵嗷！喵喵喵喵！", "meaning": "看我的飛撲接殺！"},
    {"id": "intercept_3", "category": "throw", "expression": "wow", "meow": "喵嗚！喵～喵喵！", "meaning": "不要落地！給我！"},
    {"id": "intercept_catch", "category": "throw", "expression": "handup", "meow": "喵！喵喵喵——", "meaning": "接住！啪搭打進去—"},
    {"id": "intercept_swat", "category": "throw", "expression": "handup", "meow": "喵咻——喵喵！🐾", "meaning": "嘿咻——再見！🐾"},
    {"id": "assist_1", "category": "throw", "expression": "eyeclose", "meow": "喵哈！喵喵！✨", "meaning": "空中接殺！✨"},
    {"id": "assist_2", "category": "throw", "expression": "eyeclose", "meow": "喵哼～喵喵～", "meaning": "交給我吧～"},
    {"id": "assist_3", "category": "throw", "expression": "handup", "meow": "喵嗚～喵喵！🐾", "meaning": "輕鬆打的哦 🐾"},

    # 4. 追逐垃圾桶
    {"id": "chase_start", "category": "chase", "expression": "wow", "meow": "喵欸！？喵喵喵！", "meaning": "欸！？垃圾桶別跑！"},
    {"id": "chase_1", "category": "chase", "expression": "wow", "meow": "喵！喵喵喵——！", "meaning": "別跑啊垃圾桶！"},
    {"id": "chase_2", "category": "chase", "expression": "handup", "meow": "喵喵！喵喵喵喵！", "meaning": "快停下來讓我放進去！"},
    {"id": "chase_3", "category": "chase", "expression": "wow", "meow": "喵…呼…喵喵！？", "meaning": "呼…呼…追到了沒！"},
    {"id": "chase_4", "category": "chase", "expression": "handup", "meow": "喵嗷！喵喵！🐾", "meaning": "你給我站住！🐾"},
    {"id": "jump_1", "category": "chase", "expression": "handup", "meow": "喵？！喵喵喵！！", "meaning": "飛起來了！我也要！"},
    {"id": "jump_2", "category": "chase", "expression": "handup", "meow": "喵咻——喵喵喵！", "meaning": "嘿咻——飛機！"},
    {"id": "jump_3", "category": "chase", "expression": "handup", "meow": "喵嗚！喵！喵！！", "meaning": "我要我要！下來嘛！"},
    {"id": "jump_4", "category": "chase", "expression": "handup", "meow": "喵吼！喵喵！🏀", "meaning": "看我灌籃！🏀"},
    {"id": "jump_miss", "category": "chase", "expression": "wow", "meow": "喵啊！喵喵、喵！", "meaning": "差一點沒跳到喵！再來一次！"},
    {"id": "chase_caught", "category": "chase", "expression": "handup", "meow": "喵哈！喵喵喵！🐾", "meaning": "抓到了！放進去！🐾"},
    {"id": "chase_dunk", "category": "chase", "expression": "handup", "meow": "喵嗷——喵喵！🏀🐾", "meaning": "跳起來灌籃成功！🏀🐾"},
    {"id": "chase_done_1", "category": "chase", "expression": "eyeclose", "meow": "喵呼…喵喵💦", "meaning": "終於追到了嘿嘿💦"},
    {"id": "chase_done_2", "category": "chase", "expression": "eyeclose", "meow": "喵嗚…喵喵……", "meaning": "跳得好累QQ"},
    {"id": "chase_done_3", "category": "chase", "expression": "eyeclose", "meow": "喵哼！喵、喵喵～", "meaning": "幽靈幽靈快走開～"},

    # 5. 垃圾桶歸位
    {"id": "push_start", "category": "push", "expression": "wow", "meow": "喵！喵喵喵～", "meaning": "垃圾桶推回去！"},
    {"id": "push_1", "category": "push", "expression": "handup", "meow": "喵咻…喵喵喵！", "meaning": "嘿咻…推回去放好了！"},
    {"id": "push_2", "category": "push", "expression": "handup", "meow": "喵嗯！喵喵！", "meaning": "垃圾桶要歸位的說！"},
    {"id": "push_3", "category": "push", "expression": "handup", "meow": "喵嗚…喵…喵咻！", "meaning": "這桶子好重喔…嘿咻！"},
    {"id": "push_done", "category": "push", "expression": "eyeclose", "meow": "喵～喵喵！✨", "meaning": "他回家了～✨"},
    {"id": "push_abort", "category": "push", "expression": "wow", "meow": "喵！？喵喵喵？", "meaning": "喵！？又有幽靈先生？"},

    # 6. 抓起來玩耍
    {"id": "drag_1", "category": "drag", "expression": "wow", "meow": "喵！？喵～喵嗚～", "meaning": "喵！？喵～喵嗚～"},
    {"id": "drag_2", "category": "drag", "expression": "wow", "meow": "喵哇嗚～喵喵～", "meaning": "哇嗚～QQ彈彈的！"},
    {"id": "drag_3", "category": "drag", "expression": "wow", "meow": "喵嗚…喵～喵嗚～", "meaning": "暈呼呼的～"},
    {"id": "drag_4", "category": "drag", "expression": "wow", "meow": "喵——喵嗚！！", "meaning": "高高舉起喵嗚！"},
    {"id": "drag_hover_trash", "category": "drag", "expression": "wow", "meow": "喵！？喵喵喵喵！？", "meaning": "喵！？我是垃圾！？"},
    {"id": "drag_land_air", "category": "drag", "expression": "eyeclose", "meow": "喵嗒！喵喵！🐾", "meaning": "安全著陸！🐾"},
    {"id": "drag_land_floor", "category": "drag", "expression": "eyeclose", "meow": "喵呼～喵喵～", "meaning": "這裡好舒服嘿嘿～"},

    # 7. 垃圾桶大冒險（彩蛋）
    {"id": "trash_dive", "category": "trash_easter_egg", "expression": "wow", "meow": "喵啊啊啊——！！", "meaning": "掉進垃圾桶裡了！！"},
    {"id": "trash_trapped_init", "category": "trash_easter_egg", "expression": "wow", "meow": "（桶裡）喵嗚！喵喵喵！", "meaning": "我想出去玩！"},
    {"id": "trash_mumble_1", "category": "trash_easter_egg", "expression": "wow", "meow": "（桶裡）喵嗚…喵喵……", "meaning": "喵嗚…好暗啦…"},
    {"id": "trash_mumble_2", "category": "trash_easter_egg", "expression": "wow", "meow": "（桶裡）喵…喵嗚！喵！", "meaning": "好黑喔…救我QQ…"},
    {"id": "trash_mumble_3", "category": "trash_easter_egg", "expression": "wow", "meow": "（桶裡）喵！？喵喵喵！", "meaning": "好多紙哦！"},
    {"id": "trash_poke_1", "category": "trash_easter_egg", "expression": "wow", "meow": "喵嗚！喵！喵喵！", "meaning": "搖搖晃晃～快倒了！"},
    {"id": "trash_poke_2", "category": "trash_easter_egg", "expression": "wow", "meow": "喵喵！喵喵！喵！", "meaning": "快倒了快倒了！"},
    {"id": "trash_poke_3", "category": "trash_easter_egg", "expression": "handup", "meow": "喵！喵喵喵喵！", "meaning": "快把我拉出來嘛！"},
    {"id": "trash_poke_4", "category": "trash_easter_egg", "expression": "wow", "meow": "喵嗚～喵喵喵！", "meaning": "晃好大～快出來了！"},
    {"id": "trash_tipped", "category": "trash_easter_egg", "expression": "wow", "meow": "喵碰！喵喵！！", "meaning": "碰！倒了喔喔喔！！"},
    {"id": "trash_crawl_out", "category": "trash_easter_egg", "expression": "wow", "meow": "喵呼～喵喵喵！！", "meaning": "呼～終於爬出來了！！"},
    {"id": "trash_righting", "category": "trash_easter_egg", "expression": "handup", "meow": "喵咻！喵喵——", "meaning": "順手把垃圾桶扶正！嘿咻—"},
    {"id": "trash_righted", "category": "trash_easter_egg", "expression": "eyeclose", "meow": "喵呼！喵喵～喵！", "meaning": "扶正了！下次不想再進去了～"},
    {"id": "trash_miss_throw", "category": "trash_easter_egg", "expression": "wow", "meow": "（桶裡）喵嗚…喵喵喵！", "meaning": "我在裡面幫不了你的說！"},
    {"id": "trash_hit_inside", "category": "trash_easter_egg", "expression": "wow", "meow": "（桶裡）喵！？喵喵喵！！", "meaning": "紙團砸到我啦！"},
]

CAT_LINES_BY_ID = {item["id"]: item for item in CAT_LINES_CATALOG}

CAT_LINE_GROUPS = {
    "poke": ["poke_comfy", "poke_shock", "poke_highfive", "poke_comfort", "poke_curious", "poke_company"],
    "idle": ["idle_purr", "idle_greet", "idle_hum", "idle_sun"],
    "direct": ["direct_1", "direct_2", "direct_3"],
    "assist": ["assist_1", "assist_2", "assist_3"],
    "chase_done": ["chase_done_1", "chase_done_2", "chase_done_3"],
    "intercept": ["intercept_1", "intercept_2", "intercept_3"],
    "chase": ["chase_1", "chase_2", "chase_3", "chase_4"],
    "jump_chase": ["jump_1", "jump_2", "jump_3", "jump_4"],
    "drag": ["drag_1", "drag_2", "drag_3", "drag_4"],
    "trapped_mumble": ["trash_mumble_1", "trash_mumble_2", "trash_mumble_3"],
    "trapped_poke": ["trash_poke_1", "trash_poke_2", "trash_poke_3", "trash_poke_4"],
    "push_back": ["push_1", "push_2", "push_3"],
}

DIRECT_HIT_MESSAGES = [
    "太準了！煩惱直接進垃圾桶，心情變輕了一點～",
    "漂亮的一球！把不開心的事通通丟掉吧！",
    "命中紅心！這個煩惱已經被回收處理囉 ✨",
    "好厲害！煩惱成功封印進垃圾桶了！",
]

CAT_ASSIST_MESSAGES = [
    "貓咪空中攔截成功！順手把你的煩惱拍進垃圾桶了 🐾",
    "差一點點～還好橘貓在空中神救援，煩惱成功入桶！",
    "橘貓俐落地在半空出手，把紙團拍進垃圾桶了！",
    "雖然沒丟中，但貓咪在空中接力幫你打進垃圾桶囉 ✨",
]

CAT_CHASE_MESSAGES = [
    "貓咪踢著紙團追了半天，終於成功把煩惱塞進垃圾桶了 🐾💦",
    "辛苦橘貓了！又跑又跳追著垃圾桶，煩惱終於入桶啦 ✨",
    "橘貓氣喘吁吁地追上垃圾桶，幫你把煩惱丟進去囉！",
]


def load_stats() -> dict:
    """讀取本機統計資料，如果檔案不存在就建立預設值。"""
    default_stats = {
        "total_thrown": 0,
        "direct_hits": 0,
        "cat_assists": 0,
        "cat_pokes": 0,
        "last_updated": None,
    }
    if not STATS_FILE.exists():
        return default_stats

    try:
        with STATS_FILE.open("r", encoding="utf-8") as file:
            saved = json.load(file)
        for key, value in default_stats.items():
            saved.setdefault(key, value)
        return saved
    except (json.JSONDecodeError, OSError):
        return default_stats


def save_stats(stats: dict) -> None:
    """將統計資料存回 JSON 檔案。"""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    stats["last_updated"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with STATS_FILE.open("w", encoding="utf-8") as file:
        json.dump(stats, file, ensure_ascii=False, indent=2)


def get_default_settings() -> dict:
    return {
        "custom_trash_pos": {
            "desktop": None,
            "mobile": None,
        },
        "trash_scale": GAME_CONFIG["trash_scale"],
        "cat_scale": GAME_CONFIG["cat_scale"],
        "hints_dismissed": {
            "trash_drag": False,
            "cat_interact": False,
        },
    }


def load_settings() -> dict:
    """讀取使用者在右上角設定中保存的垃圾桶位置、垃圾桶大小、貓咪大小與互動提示狀態。"""
    defaults = get_default_settings()
    if not SETTINGS_FILE.exists():
        return defaults

    try:
        with SETTINGS_FILE.open("r", encoding="utf-8") as file:
            saved = json.load(file)
        pos = saved.get("custom_trash_pos")
        if not isinstance(pos, dict):
            pos = {}
        hints = saved.get("hints_dismissed")
        if not isinstance(hints, dict):
            hints = {}
        trash_scale = saved.get("trash_scale", defaults["trash_scale"])
        cat_scale = saved.get("cat_scale", defaults["cat_scale"])
        return {
            "custom_trash_pos": {
                "desktop": pos.get("desktop"),
                "mobile": pos.get("mobile"),
            },
            "trash_scale": round(max(0.7, min(2.2, float(trash_scale))), 2),
            "cat_scale": round(max(0.6, min(3.5, float(cat_scale))), 2),
            "hints_dismissed": {
                "trash_drag": bool(hints.get("trash_drag", False)),
                "cat_interact": bool(hints.get("cat_interact", False)),
            },
        }
    except (json.JSONDecodeError, OSError, TypeError, ValueError):
        return defaults


def save_settings(settings: dict) -> None:
    """將使用者設定存回 JSON 檔案。"""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with SETTINGS_FILE.open("w", encoding="utf-8") as file:
        json.dump(settings, file, ensure_ascii=False, indent=2)


def load_collection() -> dict:
    """讀取已解鎖的貓咪台詞圖鑑紀錄。"""
    if not COLLECTION_FILE.exists():
        return {"unlocked": {}}

    try:
        with COLLECTION_FILE.open("r", encoding="utf-8") as file:
            saved = json.load(file)
        raw_unlocked = saved.get("unlocked")
        if not isinstance(raw_unlocked, dict):
            return {"unlocked": {}}
        cleaned = {}
        for line_id, meta in raw_unlocked.items():
            if line_id in CAT_LINES_BY_ID and isinstance(meta, dict):
                cleaned[line_id] = {
                    "count": max(1, int(meta.get("count", 1))),
                    "first_seen": meta.get("first_seen"),
                }
        return {"unlocked": cleaned}
    except (json.JSONDecodeError, OSError, TypeError, ValueError):
        return {"unlocked": {}}


def save_collection(collection: dict) -> None:
    """將貓咪台詞圖鑑存回 JSON 檔案。"""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with COLLECTION_FILE.open("w", encoding="utf-8") as file:
        json.dump(collection, file, ensure_ascii=False, indent=2)


def unlock_cat_line(line_id: str) -> tuple[bool, dict]:
    """記錄解鎖指定台詞，回傳 (是否為初次解鎖, 最新圖鑑資料)。"""
    collection = load_collection()
    if line_id not in CAT_LINES_BY_ID:
        return False, collection

    unlocked = collection["unlocked"]
    is_new = line_id not in unlocked
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    if is_new:
        unlocked[line_id] = {"count": 1, "first_seen": now_str}
    else:
        unlocked[line_id]["count"] = int(unlocked[line_id].get("count", 1)) + 1

    save_collection(collection)
    return is_new, collection


# 首頁路由：回傳響應式網頁畫面，並把 Python 設定、統計與台詞圖鑑傳給網頁
@app.route("/")
def home():
    stats = load_stats()
    settings = load_settings()
    collection = load_collection()
    return render_template(
        "index.html",
        config=GAME_CONFIG,
        stats=stats,
        settings=settings,
        cat_lines=CAT_LINES_CATALOG,
        cat_line_categories=CAT_LINE_CATEGORIES,
        cat_line_groups=CAT_LINE_GROUPS,
        collection=collection,
    )


# API 1：取得目前統計資料
@app.route("/api/stats", methods=["GET"])
def api_get_stats():
    return jsonify(load_stats())


# API 1.5：重置投擲計數器
@app.route("/api/stats/reset", methods=["POST"])
def api_reset_stats():
    stats = load_stats()
    stats["total_thrown"] = 0
    stats["direct_hits"] = 0
    stats["cat_assists"] = 0
    save_stats(stats)
    return jsonify({"ok": True, "stats": stats})


# API 2：記錄一次丟紙團的結果
@app.route("/api/throw-result", methods=["POST"])
def api_throw_result():
    payload = request.get_json(silent=True) or {}
    hit_type = payload.get("hit_type", "direct")
    was_chased = bool(payload.get("was_chased", False))

    stats = load_stats()
    stats["total_thrown"] += 1

    if hit_type == "cat_assist":
        stats["cat_assists"] += 1
        if was_chased:
            message = random.choice(CAT_CHASE_MESSAGES)
            line_id = random.choice(CAT_LINE_GROUPS["chase_done"])
        else:
            message = random.choice(CAT_ASSIST_MESSAGES)
            line_id = random.choice(CAT_LINE_GROUPS["assist"])
    else:
        stats["direct_hits"] += 1
        message = random.choice(DIRECT_HIT_MESSAGES)
        line_id = random.choice(CAT_LINE_GROUPS["direct"])

    save_stats(stats)
    line = CAT_LINES_BY_ID[line_id]

    return jsonify(
        {
            "ok": True,
            "stats": stats,
            "message": message,
            "cat_line_id": line["id"],
            "cat_bubble": line["meow"],
        }
    )


# API 3：戳貓咪互動時，由 Python 決定貓咪的表情與喵語對話
@app.route("/api/cat-interact", methods=["POST"])
def api_cat_interact():
    payload = request.get_json(silent=True) or {}
    action = payload.get("action", "poke")

    stats = load_stats()

    if action == "idle":
        line_id = random.choice(CAT_LINE_GROUPS["idle"])
    else:
        stats["cat_pokes"] += 1
        save_stats(stats)
        line_id = random.choice(CAT_LINE_GROUPS["poke"])

    line = CAT_LINES_BY_ID[line_id]

    return jsonify(
        {
            "ok": True,
            "line_id": line["id"],
            "expression": line["expression"],
            "text": line["meow"],
            "cat_pokes": stats["cat_pokes"],
        }
    )


# API 3.5：貓咪台詞圖鑑查詢、解鎖與重置
@app.route("/api/collection", methods=["GET"])
def api_get_collection():
    collection = load_collection()
    return jsonify(
        {
            "ok": True,
            "unlocked": collection["unlocked"],
            "total": len(CAT_LINES_CATALOG),
        }
    )


@app.route("/api/collection/unlock", methods=["POST"])
def api_unlock_collection():
    payload = request.get_json(silent=True) or {}
    line_id = str(payload.get("line_id", "")).strip()
    if line_id not in CAT_LINES_BY_ID:
        return jsonify({"ok": False, "message": "未知的台詞 ID"}), 400

    is_new, collection = unlock_cat_line(line_id)
    return jsonify(
        {
            "ok": True,
            "line_id": line_id,
            "is_new": is_new,
            "entry": collection["unlocked"][line_id],
            "unlocked_count": len(collection["unlocked"]),
            "total": len(CAT_LINES_CATALOG),
        }
    )


@app.route("/api/collection/reset", methods=["POST"])
def api_reset_collection():
    collection = {"unlocked": {}}
    save_collection(collection)
    return jsonify(
        {
            "ok": True,
            "unlocked": {},
            "unlocked_count": 0,
            "total": len(CAT_LINES_CATALOG),
        }
    )


# API 4：儲存或重設「垃圾桶初始位置」
@app.route("/api/trash-position", methods=["POST"])
def api_trash_position():
    payload = request.get_json(silent=True) or {}
    mode = "mobile" if payload.get("mode") == "mobile" else "desktop"
    reset = bool(payload.get("reset", False))

    settings = load_settings()

    if reset:
        settings["custom_trash_pos"][mode] = None
        save_settings(settings)
        return jsonify(
            {
                "ok": True,
                "mode": mode,
                "settings": settings,
                "message": "已恢復成系統預設的垃圾桶初始位置！",
            }
        )

    try:
        x_percent = max(8.0, min(92.0, float(payload.get("x_percent", 48.0))))
        y_percent = max(35.0, min(95.0, float(payload.get("y_percent", 65.0))))
    except (TypeError, ValueError):
        return jsonify({"ok": False, "message": "座標格式不正確"}), 400

    settings["custom_trash_pos"][mode] = {
        "x_percent": round(x_percent, 2),
        "y_percent": round(y_percent, 2),
    }
    save_settings(settings)

    return jsonify(
        {
            "ok": True,
            "mode": mode,
            "settings": settings,
            "message": "已儲存為新的垃圾桶初始位置！以後貓咪也會推回這裡喔 📌",
        }
    )


# API 5：儲存或重設「垃圾桶大小、貓咪大小」等設定
@app.route("/api/settings", methods=["POST"])
def api_settings():
    payload = request.get_json(silent=True) or {}
    reset_all = bool(payload.get("reset_all", False))

    if reset_all:
        settings = get_default_settings()
        save_settings(settings)
        stats = load_stats()
        stats["total_thrown"] = 0
        stats["direct_hits"] = 0
        stats["cat_assists"] = 0
        save_stats(stats)
        return jsonify(
            {
                "ok": True,
                "settings": settings,
                "stats": stats,
                "message": "已將垃圾桶位置與大小、貓咪大小與投擲計數器全部恢復預設！",
            }
        )

    settings = load_settings()

    if "trash_scale" in payload:
        try:
            settings["trash_scale"] = round(max(0.7, min(2.2, float(payload["trash_scale"]))), 2)
        except (TypeError, ValueError):
            pass

    if "cat_scale" in payload:
        try:
            settings["cat_scale"] = round(max(0.6, min(3.5, float(payload["cat_scale"]))), 2)
        except (TypeError, ValueError):
            pass

    if isinstance(payload.get("hints_dismissed"), dict):
        hints = payload["hints_dismissed"]
        if "trash_drag" in hints:
            settings["hints_dismissed"]["trash_drag"] = bool(hints["trash_drag"])
        if "cat_interact" in hints:
            settings["hints_dismissed"]["cat_interact"] = bool(hints["cat_interact"])

    save_settings(settings)
    return jsonify({"ok": True, "settings": settings})


# 啟動 Flask 網頁伺服器
if __name__ == "__main__":
    # 在電腦測試時用 127.0.0.1:5000
    # 未來如果想用同一個 Wi-Fi 的手機連線測試，可以把 host 改成 "0.0.0.0"
    app.run(debug=True, host="127.0.0.1", port=5000)
