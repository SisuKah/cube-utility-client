package dev.cubeutilityclient.hud;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.navigation.ScreenRectangle;
import org.joml.Matrix3x2fStack;

/**
 * A part the page moves by itself: one or more of the HUD's layers (Minecraft's own, or another
 * mod's), or a stretch of drawing another mod does outside them. Around its drawing the page
 * moves and scales GUI drawing to where the player put it, and measures what it drew, so the
 * next frame knows where it naturally sits. A moved part keeps its distance from the corner, edge
 * middle or centre it's nearest to, and stays inside the screen.
 */
final class LayerPart extends HudPart {
    /** Where Minecraft draws it, for parts that may have nothing on screen (a title, the boss bar). */
    interface Placeholder {
        Rect at(float width, float height);
    }

    private final Placeholder placeholder;
    /** Listed even before it was ever seen (Minecraft's main parts). */
    private final boolean always;
    final int order;
    private HudConfig.Placement placement;
    /** Where it drew in the last whole frame, unmoved; null when it drew nothing. */
    private Rect natural;
    /** What it draws in the frame being drawn, unmoved: its edges, or none yet (left > right). */
    private float drawLeft = Float.MAX_VALUE, drawTop = Float.MAX_VALUE, drawRight = -Float.MAX_VALUE, drawBottom = -Float.MAX_VALUE;
    /** Where it was last seen, unmoved, kept between starts. */
    Rect seen;

    // The move in effect while it draws: x on screen = tx + s * (x - px).
    private boolean pushed;
    private float tx, ty, px, py, s = 1f;
    private int open;

    LayerPart(String key, String name, String source, int order, Placeholder placeholder, boolean always, HudConfig.Placement placement, Rect seen) {
        super(key, name, source);
        this.order = order;
        this.placeholder = placeholder;
        this.always = always;
        this.placement = placement;
        this.seen = seen;
    }

    HudConfig.Placement placement() {
        return this.placement;
    }

    private HudConfig.Placement editable() {
        if (this.placement == null) {
            this.placement = new HudConfig.Placement();
        }
        return this.placement;
    }

    /** A new frame: what was drawn in the last one is where the part naturally sits now. */
    void frame() {
        if (this.drawLeft <= this.drawRight) {
            Rect drawn = this.natural;
            if (drawn == null || drawn.x() != this.drawLeft || drawn.y() != this.drawTop || drawn.right() != this.drawRight || drawn.bottom() != this.drawBottom) {
                drawn = new Rect(this.drawLeft, this.drawTop, this.drawRight - this.drawLeft, this.drawBottom - this.drawTop);
            }
            this.natural = drawn;
            this.seen = drawn;
        } else {
            this.natural = null;
        }
        this.drawLeft = this.drawTop = Float.MAX_VALUE;
        this.drawRight = this.drawBottom = -Float.MAX_VALUE;
    }

    /** Where it sits unmoved, from the last frame, from before, or from Minecraft's own layout. */
    private Rect base(float width, float height) {
        if (this.natural != null) {
            return this.natural;
        }
        if (this.seen != null) {
            return this.seen;
        }
        return this.placeholder == null ? null : this.placeholder.at(width, height);
    }

    /**
     * Works out the move for a part sitting at {@code base}: the anchor point of where it sits
     * (px, py), and where that point goes (tx, ty), kept inside the screen. Returns where it lands.
     */
    private Rect solve(Rect base, float width, float height) {
        HudConfig.Placement p = this.placement;
        float scale = p == null ? 1f : p.scale;
        Anchor moved = p == null ? null : p.anchor();
        Anchor anchor = moved != null ? moved : Anchor.nearest(base.centerX(), base.centerY(), width, height);
        float fromX = base.anchorX(anchor), fromY = base.anchorY(anchor);
        float toX = moved != null ? width * anchor.fx + p.x : fromX;
        float toY = moved != null ? height * anchor.fy + p.y : fromY;
        float w = base.w() * scale, h = base.h() * scale;
        Rect lands = new Rect(toX - w * anchor.fx, toY - h * anchor.fy, w, h).inside(width, height);
        this.px = fromX;
        this.py = fromY;
        this.tx = lands.x() + w * anchor.fx;
        this.ty = lands.y() + h * anchor.fy;
        this.s = scale;
        if (Math.abs(scale - 1f) < 0.001f) {
            // Whole GUI units, so unscaled text stays as sharp as Minecraft draws it.
            float dx = Math.round(this.tx - this.px), dy = Math.round(this.ty - this.py);
            this.px = 0f;
            this.py = 0f;
            this.tx = dx;
            this.ty = dy;
            this.s = 1f;
            return base.moved(base.x() + dx, base.y() + dy);
        }
        return lands;
    }

    /** Before the part draws: moves drawing to where the player put it. False when it's hidden. */
    boolean begin(GuiGraphicsExtractor graphics) {
        HudConfig.Placement p = this.placement;
        if (p != null && p.hidden) {
            return false;
        }
        if (this.open++ > 0) {
            // Already inside this part (a mod drawing a layer from within another): nothing to add.
            HudParts.capture(this);
            return true;
        }
        this.pushed = false;
        this.s = 1f;
        this.tx = this.ty = this.px = this.py = 0f;
        if (p != null && !p.isDefault()) {
            Rect base = this.base(graphics.guiWidth(), graphics.guiHeight());
            if (base != null && base.w() > 0f && base.h() > 0f) {
                this.solve(base, graphics.guiWidth(), graphics.guiHeight());
                Matrix3x2fStack pose = graphics.pose();
                pose.pushMatrix();
                pose.translate(this.tx, this.ty);
                if (this.s != 1f) {
                    pose.scale(this.s, this.s);
                }
                pose.translate(-this.px, -this.py);
                this.pushed = true;
            }
        }
        HudParts.capture(this);
        return true;
    }

    /** After the part drew. */
    void end(GuiGraphicsExtractor graphics) {
        HudParts.release(this);
        if (--this.open > 0) {
            return;
        }
        this.open = 0;
        if (this.pushed) {
            graphics.pose().popMatrix();
            this.pushed = false;
        }
    }

    /** Something the part drew landed here on screen: noted where it would be unmoved. */
    void measured(ScreenRectangle onScreen) {
        if (onScreen == null || onScreen.width() <= 0 || onScreen.height() <= 0) {
            return;
        }
        // No objects made here: this runs for every sprite and line of text a part draws, each frame.
        float inv = 1f / this.s;
        this.drawLeft = Math.min(this.drawLeft, this.px + (onScreen.left() - this.tx) * inv);
        this.drawTop = Math.min(this.drawTop, this.py + (onScreen.top() - this.ty) * inv);
        this.drawRight = Math.max(this.drawRight, this.px + (onScreen.right() - this.tx) * inv);
        this.drawBottom = Math.max(this.drawBottom, this.py + (onScreen.bottom() - this.ty) * inv);
    }

    /** Where it lands while the TSD-style region can't be skipped: far off screen. */
    static void hideByMoving(GuiGraphicsExtractor graphics) {
        graphics.pose().pushMatrix();
        graphics.pose().translate(-100000f, -100000f);
    }

    @Override
    Rect shown(float width, float height) {
        Rect base = this.base(width, height);
        if (base == null) {
            return null;
        }
        if (this.placement == null || this.placement.isDefault()) {
            return base;
        }
        // The same sums as drawing does, without touching the move in effect.
        float savedTx = this.tx, savedTy = this.ty, savedPx = this.px, savedPy = this.py, savedS = this.s;
        Rect lands = this.solve(base, width, height);
        this.tx = savedTx;
        this.ty = savedTy;
        this.px = savedPx;
        this.py = savedPy;
        this.s = savedS;
        return lands;
    }

    /** A point on screen where the part shows, as the point it would be at unmoved (for clicks on a moved chat). */
    float[] toNatural(float x, float y, float width, float height) {
        Rect base = this.base(width, height);
        if (base == null || this.placement == null || this.placement.isDefault() || base.w() <= 0f || base.h() <= 0f) {
            return new float[] {x, y};
        }
        float savedTx = this.tx, savedTy = this.ty, savedPx = this.px, savedPy = this.py, savedS = this.s;
        this.solve(base, width, height);
        float[] at = {this.px + (x - this.tx) / this.s, this.py + (y - this.ty) / this.s};
        this.tx = savedTx;
        this.ty = savedTy;
        this.px = savedPx;
        this.py = savedPy;
        this.s = savedS;
        return at;
    }

    @Override
    boolean live() {
        return this.natural != null;
    }

    @Override
    public boolean hidden() {
        return this.placement != null && this.placement.hidden;
    }

    @Override
    public void setHidden(boolean hidden) {
        this.editable().hidden = hidden;
    }

    @Override
    float scale() {
        return this.placement == null ? 1f : this.placement.scale;
    }

    @Override
    void setScale(float scale) {
        this.editable().scale = Math.max(this.minScale(), Math.min(this.maxScale(), Math.round(scale * 20f) / 20f));
    }

    @Override
    void moveTo(float left, float top, float width, float height) {
        Rect now = this.shown(width, height);
        if (now == null) {
            return;
        }
        Rect lands = now.moved(left, top).inside(width, height);
        Anchor anchor = Anchor.nearest(lands.centerX(), lands.centerY(), width, height);
        HudConfig.Placement p = this.editable();
        p.anchor = anchor.name();
        p.x = Math.round(lands.anchorX(anchor) - width * anchor.fx);
        p.y = Math.round(lands.anchorY(anchor) - height * anchor.fy);
    }

    @Override
    void reset() {
        this.placement = null;
    }

    @Override
    public boolean isDefault() {
        return this.placement == null || this.placement.isDefault();
    }

    @Override
    boolean moved() {
        return this.placement != null && this.placement.anchor() != null;
    }

    @Override
    boolean listed() {
        return this.always || this.natural != null || this.seen != null || !this.isDefault();
    }
}
