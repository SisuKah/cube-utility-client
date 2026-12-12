package dev.cubeutilityclient.hud;

import net.minecraft.client.gui.navigation.ScreenRectangle;

/** A rectangle in GUI units. */
record Rect(float x, float y, float w, float h) {
    static Rect of(ScreenRectangle r) {
        return new Rect(r.left(), r.top(), r.width(), r.height());
    }

    float right() {
        return this.x + this.w;
    }

    float bottom() {
        return this.y + this.h;
    }

    float centerX() {
        return this.x + this.w / 2f;
    }

    float centerY() {
        return this.y + this.h / 2f;
    }

    boolean contains(double px, double py) {
        return px >= this.x && py >= this.y && px < this.x + this.w && py < this.y + this.h;
    }

    Rect union(Rect other) {
        if (other == null) {
            return this;
        }
        float left = Math.min(this.x, other.x), top = Math.min(this.y, other.y);
        return new Rect(left, top, Math.max(this.right(), other.right()) - left, Math.max(this.bottom(), other.bottom()) - top);
    }

    Rect moved(float left, float top) {
        return new Rect(left, top, this.w, this.h);
    }

    /** Moved as little as possible to lie inside the screen (its top-left, when it's bigger than the screen). */
    Rect inside(float width, float height) {
        float left = Math.max(0f, Math.min(width - this.w, this.x));
        float top = Math.max(0f, Math.min(height - this.h, this.y));
        return new Rect(left, top, this.w, this.h);
    }

    /** A point of the rectangle: its corner, edge middle or centre that matches the anchor. */
    float anchorX(Anchor anchor) {
        return this.x + this.w * anchor.fx;
    }

    float anchorY(Anchor anchor) {
        return this.y + this.h * anchor.fy;
    }

    float area() {
        return this.w * this.h;
    }
}
