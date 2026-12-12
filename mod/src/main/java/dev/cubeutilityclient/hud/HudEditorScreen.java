package dev.cubeutilityclient.hud;

import com.mojang.blaze3d.platform.InputConstants;
import dev.cubeutilityclient.render.Fonts;
import dev.cubeutilityclient.render.Paint;
import dev.cubeutilityclient.render.QuadBatch;
import dev.cubeutilityclient.render.Rgb;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.FontDescription;

/**
 * The HUD editor: the game keeps running behind it with the whole HUD showing, and every part of
 * it, whichever mod draws it, has a frame around it. Drag a part to move it (it snaps to the
 * screen's edges and middle and to other parts; hold Alt to place it freely), scroll over it to
 * make it bigger or smaller, right-click it to hide or show it. Parts with nothing on screen right
 * now (a title, the boss bar) show where they'd be. Everything saves as it changes.
 */
public final class HudEditorScreen extends Screen {
    private static final int TEXT = 0xE9EFEE, TEXT_2 = 0x9AABA9, TEXT_3 = 0x7E8F8D, GOLD = 0xE4C084, TEAL = 0x46C2B8, INK = 0x15100A;
    /** How close, in GUI units, an edge has to come to another to snap to it. */
    private static final float SNAP = 4f;

    private final Screen parent;
    private final long opened = System.nanoTime();
    private List<HudPart> parts = new ArrayList<>();
    private HudPart hovered, selected, dragging;
    private float grabX, grabY;
    /** Snap lines being shown while dragging, in GUI units (NaN for none). */
    private float guideX = Float.NaN, guideY = Float.NaN;
    private boolean unhid;
    private boolean dirty;
    // The toolbar's buttons and the chosen part's tag, in GUI units, as last drawn.
    private Rect resetAllButton, doneButton, resetButton, hideButton, toolbarArea, tagArea;
    private HudPart tagPart;

    public HudEditorScreen(Screen parent) {
        super(Component.literal("HUD editor"));
        this.parent = parent;
    }

    @Override
    protected void init() {
        // F1 hides the HUD; there would be nothing to edit.
        if (this.minecraft.gui.hud.isHidden()) {
            this.minecraft.gui.hud.toggle();
            this.unhid = true;
        }
        HudParts.install();
    }

    @Override
    public boolean isPauseScreen() {
        return false;
    }

    @Override
    public void removed() {
        this.saveNow();
        if (this.unhid && !this.minecraft.gui.hud.isHidden()) {
            this.minecraft.gui.hud.toggle();
        }
        this.unhid = false;
    }

    @Override
    public void onClose() {
        this.minecraft.gui.setScreen(this.parent);
    }

    private void saveNow() {
        if (this.dirty) {
            HudParts.save();
            this.dirty = false;
        }
    }

    // ------------------------------------------------------------------ drawing

    @Override
    public void extractBackground(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
        // No blur and no menu background: the HUD has to show. Only a light shade, so frames read.
        Paint paint = new Paint(graphics);
        paint.solid().rect(0f, 0f, paint.width, paint.height, Rgb.alpha(0x05090A, 0.22f * this.appear()));
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
        Paint paint = new Paint(graphics);
        float g = paint.guiScale, k = this.appear();
        this.parts = HudParts.all(this.width, this.height);
        if (this.dragging == null) {
            // Over the chosen part's tag (its Reset and Hide), the tag stays put.
            boolean onTag = this.tagArea != null && this.tagPart != null && this.tagArea.contains(mouseX, mouseY);
            // The toolbar's buttons come first; parts under the rest of the toolbar can still be picked up.
            boolean onButton = hit(this.doneButton, mouseX, mouseY) || hit(this.resetAllButton, mouseX, mouseY);
            this.hovered = onTag ? this.tagPart : onButton ? null : this.partAt(mouseX, mouseY);
        }
        if (this.selected != null && !this.parts.contains(this.selected)) {
            this.selected = null;
        }

        // Snap lines.
        QuadBatch lines = paint.solid();
        if (!Float.isNaN(this.guideX)) {
            float x = Math.round(this.guideX * g);
            lines.rect(x, 0f, x + 1f, paint.height, Rgb.alpha(GOLD, 0.55f * k));
        }
        if (!Float.isNaN(this.guideY)) {
            float y = Math.round(this.guideY * g);
            lines.rect(0f, y, paint.width, y + 1f, Rgb.alpha(GOLD, 0.55f * k));
        }

        // A frame around every part; the one under the mouse and the chosen one in gold.
        FontDescription small = Fonts.label(Math.max(9f, 4.5f * g));
        for (HudPart part : this.parts) {
            Rect r = part.shown(this.width, this.height);
            if (r == null) {
                continue;
            }
            float x0 = Math.round(r.x() * g), y0 = Math.round(r.y() * g), x1 = Math.round(r.right() * g), y1 = Math.round(r.bottom() * g);
            boolean hot = part == this.hovered || part == this.dragging, chosen = part == this.selected;
            QuadBatch box = paint.solid();
            if (part.hidden()) {
                box.rect(x0, y0, x1, y1, Rgb.alpha(0x000000, 0.28f * k));
                dashed(box, x0, y0, x1, y1, Rgb.alpha(0xFFFFFF, (hot ? 0.55f : 0.28f) * k), g);
                this.label(paint, part.name + " (hidden)", small, x0, y0, x1, y1, Rgb.alpha(TEXT_3, k));
            } else if (!part.live()) {
                // Nothing on screen right now (a title, a widget only shown in games): a quiet outline of where it goes.
                box.rect(x0, y0, x1, y1, Rgb.alpha(hot || chosen ? GOLD : TEAL, (hot || chosen ? 0.12f : 0.045f) * k));
                dashed(box, x0, y0, x1, y1, Rgb.alpha(hot || chosen ? GOLD : TEAL, (hot || chosen ? 0.9f : 0.32f) * k), g);
                this.label(paint, part.name, small, x0, y0, x1, y1, Rgb.alpha(hot || chosen ? TEXT : TEXT_3, (hot || chosen ? 1f : 0.75f) * k));
            } else {
                box.rect(x0, y0, x1, y1, Rgb.alpha(hot || chosen ? GOLD : 0xFFFFFF, (hot || chosen ? 0.09f : 0.035f) * k));
                outline(box, x0, y0, x1, y1, Math.max(1f, Math.round(g * (chosen ? 0.75f : 0.5f))),
                        Rgb.alpha(hot || chosen ? GOLD : 0xFFFFFF, (hot || chosen ? 0.95f : 0.32f) * k));
            }
        }

        // The name of the part under the mouse (or the chosen one), with its size and what to do with it.
        HudPart tagged = this.dragging != null ? this.dragging : this.hovered != null ? this.hovered : this.selected;
        this.resetButton = this.hideButton = null;
        this.tagArea = null;
        this.tagPart = null;
        if (tagged != null) {
            Rect r = tagged.shown(this.width, this.height);
            if (r != null) {
                this.tag(paint, tagged, r, tagged == this.selected && this.dragging == null, k);
            }
        }
        this.toolbar(paint, mouseX, mouseY, k);
        super.extractRenderState(graphics, mouseX, mouseY, a);
    }

    /** A frame's border, {@code t} pixels wide. */
    private static void outline(QuadBatch box, float x0, float y0, float x1, float y1, float t, int color) {
        box.rect(x0, y0, x1, y0 + t, color);
        box.rect(x0, y1 - t, x1, y1, color);
        box.rect(x0, y0 + t, x0 + t, y1 - t, color);
        box.rect(x1 - t, y0 + t, x1, y1 - t, color);
    }

    /** A dashed border, for parts that aren't on screen right now. */
    private static void dashed(QuadBatch box, float x0, float y0, float x1, float y1, int color, float g) {
        float t = Math.max(1f, Math.round(g * 0.5f)), dash = Math.max(3f, Math.round(g * 2f)), gap = Math.max(2f, Math.round(g * 1.5f));
        for (float x = x0; x < x1; x += dash + gap) {
            float end = Math.min(x1, x + dash);
            box.rect(x, y0, end, y0 + t, color);
            box.rect(x, y1 - t, end, y1, color);
        }
        for (float y = y0; y < y1; y += dash + gap) {
            float end = Math.min(y1, y + dash);
            box.rect(x0, y, x0 + t, end, color);
            box.rect(x1 - t, y, x1, end, color);
        }
    }

    /** A part's name in the middle of its frame, when it fits. */
    private void label(Paint paint, String text, FontDescription font, float x0, float y0, float x1, float y1, int color) {
        float tw = Paint.measure(text, font, 0f), size = Fonts.size(font);
        if (tw + 6f > x1 - x0 || size + 4f > y1 - y0) {
            return;
        }
        paint.text(text, font, Math.round((x0 + x1 - tw) / 2f), Math.round((y0 + y1) / 2f + size * 0.36f), color, 0f);
    }

    /** A small glass tag above (or below) a part: its name, who draws it, its size, and Reset and Hide for the chosen one. */
    private void tag(Paint paint, HudPart part, Rect r, boolean withButtons, float k) {
        float g = paint.guiScale;
        FontDescription name = Fonts.label(Math.max(10f, 5.5f * g));
        FontDescription meta = Fonts.label(Math.max(9f, 4.5f * g));
        FontDescription button = Fonts.strong(Math.max(8f, 4f * g));
        int percent = Math.round(part.scale() * 100f);
        String info = part.source + (percent != 100 ? "  ·  " + percent + "%" : "");
        float pad = Math.round(Math.max(6f, 3.5f * g)), gap = Math.round(Math.max(6f, 3f * g));
        float nameW = Paint.measure(part.name, name, 0f), infoW = Paint.measure(info, meta, 0f);
        float h = Math.round(Math.max(22f, 11f * g));
        String hideText = part.hidden() ? "SHOW" : "HIDE";
        float resetW = withButtons && !part.isDefault() ? Paint.measure("RESET", button, 1f) + pad * 1.6f : 0f;
        float hideW = withButtons ? Paint.measure(hideText, button, 1f) + pad * 1.6f : 0f;
        float w = pad + nameW + gap + infoW + (resetW > 0f ? gap + resetW : 0f) + (hideW > 0f ? gap * 0.6f + hideW : 0f) + pad;
        float x = Math.round(Math.max(4f, Math.min(paint.width - w - 4f, r.centerX() * g - w / 2f)));
        float above = r.y() * g - h - Math.round(g * 2f);
        float y = Math.round(above >= 4f ? above : r.bottom() * g + Math.round(g * 2f));
        QuadBatch glass = paint.solid();
        Paint.roundedRect(glass, x, y, w, h, h / 2f, 1f, Rgb.alpha(0x060B0C, 0.9f * k), Rgb.alpha(GOLD, 0.35f * k));
        if (withButtons) {
            this.tagArea = new Rect(x / g, y / g, w / g, h / g);
            this.tagPart = part;
        }
        float baseline = Math.round(y + h / 2f + Fonts.size(name) * 0.36f);
        float pen = x + pad;
        paint.text(part.name, name, pen, baseline, Rgb.alpha(TEXT, k), 0f);
        pen += nameW + gap;
        paint.text(info, meta, pen, Math.round(y + h / 2f + Fonts.size(meta) * 0.36f), Rgb.alpha(TEXT_2, k), 0f);
        pen += infoW;
        float bh = Math.round(h * 0.72f), by = Math.round(y + (h - bh) / 2f);
        if (resetW > 0f) {
            pen += gap;
            this.resetButton = this.pill(paint, "RESET", button, pen, by, resetW, bh, false, k);
            pen += resetW;
        }
        if (hideW > 0f) {
            pen += gap * 0.6f;
            this.hideButton = this.pill(paint, hideText, button, pen, by, hideW, bh, false, k);
        }
    }

    /** A small pill button; returns where it is, in GUI units. */
    private Rect pill(Paint paint, String text, FontDescription font, float x, float y, float w, float h, boolean gold, float k) {
        float g = paint.guiScale;
        if (gold) {
            Paint.capsule(paint.solid(), x, y, w, h, 0f, (px, py) -> Rgb.alpha(GOLD, k), 0, false);
        } else {
            Paint.roundedRect(paint.solid(), x, y, w, h, h / 2f, 1f, Rgb.alpha(0xFFFFFF, 0.06f * k), Rgb.alpha(0xFFFFFF, 0.16f * k));
        }
        float tw = Paint.measure(text, font, 1f);
        paint.text(text, font, Math.round(x + (w - tw) / 2f), Math.round(y + h / 2f + Fonts.size(font) * 0.36f), Rgb.alpha(gold ? INK : GOLD, k), 1f);
        return new Rect(x / g, y / g, w / g, h / g);
    }

    /** The toolbar at the top: what the editor does, Reset all and Done. Faded while dragging. */
    private void toolbar(Paint paint, int mouseX, int mouseY, float k) {
        float g = paint.guiScale;
        // Faded while dragging, and over a part it covers, so that part can be seen and picked up.
        boolean covering = false;
        if (this.toolbarArea != null && this.hovered != null) {
            Rect r = this.hovered.shown(this.width, this.height);
            covering = r != null && r.x() < this.toolbarArea.right() && r.right() > this.toolbarArea.x() && r.y() < this.toolbarArea.bottom()
                    && r.bottom() > this.toolbarArea.y();
        }
        float fade = this.dragging != null || covering ? 0.3f : 1f;
        FontDescription title = Fonts.strong(Math.max(9f, 4.5f * g));
        FontDescription hint = Fonts.label(Math.max(9f, 4.5f * g));
        FontDescription button = Fonts.strong(Math.max(8f, 4f * g));
        String help = "Drag to move  ·  Scroll to resize  ·  Right-click to hide  ·  Alt to place freely";
        float pad = Math.round(Math.max(10f, 6f * g)), gap = Math.round(Math.max(10f, 5f * g));
        float h = Math.round(Math.max(30f, 15f * g));
        float bh = Math.round(h * 0.68f);
        float titleW = Paint.measure("HUD EDITOR", title, 1.5f), helpW = Paint.measure(help, hint, 0f);
        float resetW = Paint.measure("RESET ALL", button, 1f) + pad * 1.4f, doneW = Paint.measure("DONE", button, 1f) + pad * 2f;
        float w = pad + titleW + gap + helpW + gap + resetW + gap * 0.6f + doneW + pad * 0.6f;
        if (w > paint.width - 16f) {
            // A narrow window: the toolbar keeps its buttons and drops the help.
            helpW = -gap;
            w = pad + titleW + gap + resetW + gap * 0.6f + doneW + pad * 0.6f;
            help = "";
        }
        float x = Math.round((paint.width - w) / 2f), y = Math.round(Math.max(8f, 5f * g));
        this.toolbarArea = new Rect(x / g, y / g, w / g, h / g);
        Paint.roundedRect(paint.solid(), x, y, w, h, h / 2f, 1f, Rgb.alpha(0x060B0C, 0.88f * k * fade), Rgb.alpha(0xFFFFFF, 0.1f * k * fade));
        float pen = x + pad;
        paint.text("HUD EDITOR", title, pen, Math.round(y + h / 2f + Fonts.size(title) * 0.36f), Rgb.alpha(GOLD, k * fade), 1.5f);
        pen += titleW + gap;
        if (!help.isEmpty()) {
            paint.text(help, hint, pen, Math.round(y + h / 2f + Fonts.size(hint) * 0.36f), Rgb.alpha(TEXT_2, k * fade), 0f);
        }
        pen += helpW + gap;
        float by = Math.round(y + (h - bh) / 2f);
        this.resetAllButton = this.pill(paint, "RESET ALL", button, pen, by, resetW, bh, false, k * fade);
        pen += resetW + gap * 0.6f;
        this.doneButton = this.pill(paint, "DONE", button, pen, by, doneW, bh, true, k * fade);
    }

    private float appear() {
        float t = (System.nanoTime() - this.opened) / 1e9f;
        float k = Math.max(0f, Math.min(1f, t / 0.2f));
        return 1f - (1f - k) * (1f - k);
    }

    // ------------------------------------------------------------------ input

    /** The part under the mouse: one with something on screen first, then the smallest. */
    private HudPart partAt(double mx, double my) {
        HudPart best = null;
        float bestArea = Float.MAX_VALUE;
        boolean bestLive = false;
        for (HudPart part : this.parts) {
            Rect r = part.shown(this.width, this.height);
            if (r == null || !r.contains(mx, my)) {
                continue;
            }
            boolean live = part.live() && !part.hidden();
            if (best == null || live && !bestLive || live == bestLive && r.area() < bestArea) {
                best = part;
                bestArea = r.area();
                bestLive = live;
            }
        }
        return best;
    }

    private static boolean hit(Rect button, double mx, double my) {
        return button != null && button.contains(mx, my);
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        double mx = event.x(), my = event.y();
        if (event.button() == InputConstants.MOUSE_BUTTON_LEFT) {
            if (hit(this.doneButton, mx, my)) {
                this.onClose();
                return true;
            }
            if (hit(this.resetAllButton, mx, my)) {
                HudParts.resetAll(this.width, this.height);
                this.selected = null;
                this.dirty = false;
                return true;
            }
            if (this.selected != null && hit(this.resetButton, mx, my)) {
                this.selected.reset();
                this.changed();
                return true;
            }
            if (this.selected != null && hit(this.hideButton, mx, my)) {
                this.selected.setHidden(!this.selected.hidden());
                this.changed();
                return true;
            }
            if (hit(this.tagArea, mx, my)) {
                return true;
            }
        }
        HudPart part = hit(this.doneButton, mx, my) || hit(this.resetAllButton, mx, my) ? null : this.partAt(mx, my);
        if (part == null) {
            this.selected = null;
            return super.mouseClicked(event, doubleClick);
        }
        if (event.button() == InputConstants.MOUSE_BUTTON_RIGHT) {
            part.setHidden(!part.hidden());
            this.selected = part;
            this.changed();
            return true;
        }
        if (event.button() == InputConstants.MOUSE_BUTTON_LEFT) {
            Rect r = part.shown(this.width, this.height);
            if (r != null) {
                this.selected = part;
                this.dragging = part;
                this.grabX = (float) (mx - r.x());
                this.grabY = (float) (my - r.y());
            }
            return true;
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override
    public boolean mouseDragged(MouseButtonEvent event, double dx, double dy) {
        HudPart part = this.dragging;
        if (part == null) {
            return super.mouseDragged(event, dx, dy);
        }
        Rect r = part.shown(this.width, this.height);
        if (r == null) {
            return true;
        }
        float left = (float) event.x() - this.grabX, top = (float) event.y() - this.grabY;
        this.guideX = this.guideY = Float.NaN;
        if (!event.hasAltDown()) {
            float[] snapped = this.snap(part, new Rect(left, top, r.w(), r.h()));
            left = snapped[0];
            top = snapped[1];
        }
        part.moveTo(left, top, this.width, this.height);
        this.dirty = true;
        return true;
    }

    /** Pulls a part being dragged onto the screen's edges and middle, and onto other parts' edges and middles. */
    private float[] snap(HudPart moving, Rect r) {
        List<Float> xs = new ArrayList<>(List.of(0f, this.width / 2f, (float) this.width));
        List<Float> ys = new ArrayList<>(List.of(0f, this.height / 2f, (float) this.height));
        for (HudPart other : this.parts) {
            if (other == moving) {
                continue;
            }
            Rect o = other.shown(this.width, this.height);
            if (o != null) {
                xs.add(o.x());
                xs.add(o.centerX());
                xs.add(o.right());
                ys.add(o.y());
                ys.add(o.centerY());
                ys.add(o.bottom());
            }
        }
        float[] edgesX = {r.x(), r.centerX(), r.right()}, edgesY = {r.y(), r.centerY(), r.bottom()};
        float bestDx = Float.NaN, lineX = Float.NaN;
        for (float edge : edgesX) {
            for (float line : xs) {
                float d = line - edge;
                if (Math.abs(d) <= SNAP && (Float.isNaN(bestDx) || Math.abs(d) < Math.abs(bestDx))) {
                    bestDx = d;
                    lineX = line;
                }
            }
        }
        float bestDy = Float.NaN, lineY = Float.NaN;
        for (float edge : edgesY) {
            for (float line : ys) {
                float d = line - edge;
                if (Math.abs(d) <= SNAP && (Float.isNaN(bestDy) || Math.abs(d) < Math.abs(bestDy))) {
                    bestDy = d;
                    lineY = line;
                }
            }
        }
        // Lines on the screen's edge show nothing useful; snapping there still happens.
        this.guideX = lineX == 0f || lineX == this.width ? Float.NaN : lineX;
        this.guideY = lineY == 0f || lineY == this.height ? Float.NaN : lineY;
        return new float[] {r.x() + (Float.isNaN(bestDx) ? 0f : bestDx), r.y() + (Float.isNaN(bestDy) ? 0f : bestDy)};
    }

    @Override
    public boolean mouseReleased(MouseButtonEvent event) {
        if (this.dragging != null) {
            this.dragging = null;
            this.guideX = this.guideY = Float.NaN;
            this.saveNow();
            return true;
        }
        return super.mouseReleased(event);
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double scrollX, double scrollY) {
        HudPart part = this.partAt(mouseX, mouseY);
        if (part == null || scrollY == 0) {
            return super.mouseScrolled(mouseX, mouseY, scrollX, scrollY);
        }
        part.setScale(part.scale() + (scrollY > 0 ? 0.05f : -0.05f));
        this.selected = part;
        this.changed();
        return true;
    }

    @Override
    public boolean keyPressed(KeyEvent event) {
        if (event.isEscape()) {
            this.onClose();
            return true;
        }
        HudPart part = this.selected != null ? this.selected : this.hovered;
        if (part != null) {
            int step = event.hasShiftDown() ? 5 : 1;
            int key = event.key();
            float dx = key == InputConstants.KEY_LEFT ? -step : key == InputConstants.KEY_RIGHT ? step : 0;
            float dy = key == InputConstants.KEY_UP ? -step : key == InputConstants.KEY_DOWN ? step : 0;
            if (dx != 0 || dy != 0) {
                Rect r = part.shown(this.width, this.height);
                if (r != null) {
                    part.moveTo(r.x() + dx, r.y() + dy, this.width, this.height);
                    this.selected = part;
                    this.changed();
                }
                return true;
            }
            if (key == InputConstants.KEY_R) {
                part.reset();
                this.changed();
                return true;
            }
            if (key == InputConstants.KEY_DELETE || key == InputConstants.KEY_H) {
                part.setHidden(!part.hidden());
                this.changed();
                return true;
            }
        }
        return super.keyPressed(event);
    }

    private void changed() {
        this.dirty = true;
        this.saveNow();
    }
}
