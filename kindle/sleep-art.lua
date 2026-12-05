-- sleep-art.lua: turn any picture (JPG, PNG, WebP, GIF...) into a full-screen gray PNG for the Sleep page.
-- Uses KOReader's own image libraries, so nothing extra is installed. kdash runs it from KOReader's folder:
--   cd /mnt/us/koreader && ./luajit /mnt/us/kindledash/sleep-art.lua <in> <out.png> [width] [height] [white|black]
-- The picture is scaled to fill the whole screen and cropped evenly on the long side (no edges),
-- see-through parts get the background colour, and it is dithered to the 16 grays the screen can show.
local src, dst = arg[1], arg[2]
local W, H = tonumber(arg[3] or "") or 1236, tonumber(arg[4] or "") or 1648
local dark = arg[5] == "black"
if not (src and dst) then io.stderr:write("usage: sleep-art.lua <in> <out.png> [w] [h] [white|black]\n"); os.exit(2) end

local ffi = require("ffi")
ffi.log = function() end  -- quiet KOReader's library-loading messages
require("setupkoenv")  -- KOReader's search paths and library loader (needs the current folder to be KOReader's)
local BB = require("ffi/blitbuffer")
local mupdf = require("ffi/mupdf")

local ok, img = pcall(mupdf.renderImageFile, src)
if not ok or not img then io.stderr:write("can't read " .. src .. ": " .. tostring(img) .. "\n"); os.exit(1) end
local w, h = img:getWidth(), img:getHeight()
local s = math.max(W / w, H / h)
local nw, nh = math.max(1, math.floor(w * s + 0.5)), math.max(1, math.floor(h * s + 0.5))
local fit = (nw == w and nh == h) and img or mupdf.scaleBlitBuffer(img, nw, nh)

local out = BB.new(W, H, BB.TYPE_BB8)
out:fill(dark and BB.COLOR_BLACK or BB.COLOR_WHITE)
-- Straight-alpha blit with dithering into 8-bit gray: transparent parts show the background,
-- colours become gray, and the result is dithered to the screen's 16 levels.
out:ditheralphablitFrom(fit, 0, 0, math.max(0, math.floor((nw - W) / 2)), math.max(0, math.floor((nh - H) / 2)), W, H)
local wok, err = out:writePNG(dst)
if wok == false then io.stderr:write("can't write " .. dst .. ": " .. tostring(err) .. "\n"); os.exit(1) end
print(string.format("%s: %dx%d -> %dx%d on a %dx%d screen", src, w, h, nw, nh, W, H))
