-- swipe.lua: turns swipes on the Kindle's touchscreen into page changes for kdash.
-- Run by kdash with KOReader's LuaJIT:  luajit swipe.lua <event device> <log file>
-- kdash stops the home screen first; then this grabs the touchscreen so only the dashboard gets touches.
-- Swipe left = next page, swipe right = previous page, tap = press what's under your finger
-- (e.g. a chart range on Markets), hold 3 seconds = stop the dashboard.
local ffi = require("ffi")
ffi.cdef[[
int open(const char *path, int flags);
int ioctl(int fd, unsigned long request, ...);
unsigned int sleep(unsigned int seconds);
long read(int fd, void *buf, unsigned long count);
struct kd_input_event { long sec; long usec; unsigned short type; unsigned short code; int value; };
struct kd_absinfo { int value; int minimum; int maximum; int fuzz; int flat; int resolution; };
]]

local dev, logf = arg[1], arg[2] or "/var/tmp/kdash.log"
local D = os.getenv("KDASH_DIR") or "/mnt/us/kindledash"
local MIN = tonumber(os.getenv("SWIPE_MIN") or "") or 200      -- touch units a swipe must travel
local SWAP = os.getenv("SWIPE_SWAP_XY") == "1"                  -- for panels that report x and y swapped
local FLIP = os.getenv("SWIPE_FLIP") == "1"                     -- for panels whose x runs right to left
local DEBUG = os.getenv("SWIPE_DEBUG") == "1"                   -- log every touch
local FLIP_Y = os.getenv("SWIPE_FLIP_Y") == "1"                 -- for panels whose y runs bottom to top
local SW, SH = tonumber(os.getenv("SCREEN_W") or "") or 1236, tonumber(os.getenv("SCREEN_H") or "") or 1648

local function log(msg)
  local f = io.open(logf, "a"); if f then f:write(os.date("%m-%d %H:%M:%S "), msg, "\n"); f:close() end
end

local fd = ffi.C.open(dev, 0)
if fd < 0 then log("swipe: can't open " .. tostring(dev)); os.exit(1) end
if os.getenv("SWIPE_GRAB") ~= "0" then
  -- EVIOCGRAB: only we get the touches until this process exits.
  -- The home screen can take a few seconds to let go of it after kdash stops it, so try a few times.
  local ok, err = false, 0
  for _ = 1, 10 do
    if ffi.C.ioctl(fd, 0x40044590, ffi.cast("unsigned long", 1)) == 0 then ok = true; break end
    err = ffi.errno(); ffi.C.sleep(1)
  end
  if ok then log("swipe: touchscreen grabbed")
  else log("swipe: couldn't grab the touchscreen (errno " .. err .. (err == 16 and ", another program holds it" or "") .. "); the Kindle will see touches too") end
end
log("swipe: listening on " .. dev)

-- The panel's coordinate range (EVIOCGABS), to turn a tap into a screen pixel.
local function range(code)
  local a = ffi.new("struct kd_absinfo")
  if ffi.C.ioctl(fd, 0x80184540 + code, a) == 0 and a.maximum > a.minimum then return { a.minimum, a.maximum } end
end
local RX, RY = range(0x35) or range(0x00), range(0x36) or range(0x01)
local function scale(v, r, size) if not r then return v end; return math.floor((v - r[1]) * size / (r[2] - r[1] + 1)) end
local function toScreen(tx, ty)
  local px, py
  if SWAP then px, py = scale(ty, RY, SW), scale(tx, RX, SH) else px, py = scale(tx, RX, SW), scale(ty, RY, SH) end
  if FLIP then px = SW - 1 - px end
  if FLIP_Y then py = SH - 1 - py end
  return px, py
end
local taps = 0

local ev = ffi.new("struct kd_input_event")
local size = ffi.sizeof(ev)
local down, x, y, x0, y0, t0 = false, nil, nil, nil, nil, 0
local seen = false

local function finish(t)
  if not down then return end
  down = false
  if not (x0 and x) then return end
  local dx, dy = x - x0, y - y0
  if DEBUG then log(string.format("swipe: touch %d,%d -> %d,%d (%.1fs)", x0, y0, x, y, t - t0)) end
  if SWAP then dx, dy = dy, dx end
  if FLIP then dx = -dx end
  if math.abs(dx) >= MIN and math.abs(dx) > 1.5 * math.abs(dy) then
    local step = dx < 0 and "next" or "prev"
    log(string.format("swipe: %s (dx=%d dy=%d)", step, dx, dy))
    os.execute("sh " .. D .. "/kdash step " .. step .. " >/dev/null 2>&1")
  elseif math.abs(dx) < 40 and math.abs(dy) < 40 and t - t0 < 1 then
    local px, py = toScreen(x0, y0)
    taps = taps + 1
    if taps <= 3 or DEBUG then log(string.format("swipe: tap at %d,%d (panel %d,%d)", px, py, x0, y0)) end
    -- In the background, so a slow network doesn't hold up the next touch.
    os.execute(string.format("sh %s/kdash tap %d %d >/dev/null 2>&1 &", D, px, py))
  elseif math.abs(dx) < 60 and math.abs(dy) < 60 and t - t0 >= 3 then
    log("swipe: long press, stopping the dashboard")
    os.execute("sh " .. D .. "/kdash stop >/dev/null 2>&1 &")
  elseif math.abs(dx) + math.abs(dy) > 60 then
    log(string.format("swipe: ignored (dx=%d dy=%d)", dx, dy)) -- helps tune SWIPE_MIN / SWIPE_SWAP_XY
  end
end

while true do
  local n = ffi.C.read(fd, ev, size)
  if n ~= size then log("swipe: read failed, exiting"); break end
  local typ, code, val = ev.type, ev.code, ev.value
  local t = tonumber(ev.sec) + tonumber(ev.usec) / 1e6
  if not seen then seen = true; log("swipe: first touch event received") end
  if typ == 3 then                                   -- EV_ABS
    if code == 0x35 or code == 0x00 then x = val     -- ABS_MT_POSITION_X / ABS_X
    elseif code == 0x36 or code == 0x01 then y = val -- ABS_MT_POSITION_Y / ABS_Y
    elseif code == 0x39 then                         -- ABS_MT_TRACKING_ID: >= 0 finger down, -1 lifted
      if val >= 0 then if not down then down, x0, y0, t0 = true, nil, nil, t end else finish(t) end
    end
  elseif typ == 1 and code == 0x14a then             -- BTN_TOUCH
    if val == 1 then if not down then down, x0, y0, t0 = true, nil, nil, t end else finish(t) end
  elseif typ == 0 and code == 0 then                 -- SYN_REPORT: first full position of this touch
    if down and not x0 and x and y then x0, y0 = x, y end
  end
end
