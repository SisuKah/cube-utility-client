package dev.cubeutilityclient.hud;

/**
 * The point of the screen a moved HUD part keeps its distance from: a corner, the middle of an
 * edge, or the centre. A part placed near the right edge stays that far from the right edge in a
 * wider or narrower window, and grows away from it when it gets bigger.
 */
enum Anchor {
    TOP_LEFT(0f, 0f),
    TOP_CENTER(0.5f, 0f),
    TOP_RIGHT(1f, 0f),
    MIDDLE_LEFT(0f, 0.5f),
    CENTER(0.5f, 0.5f),
    MIDDLE_RIGHT(1f, 0.5f),
    BOTTOM_LEFT(0f, 1f),
    BOTTOM_CENTER(0.5f, 1f),
    BOTTOM_RIGHT(1f, 1f);

    /** Where along the width and the height the point is: 0, a half or 1. */
    final float fx, fy;

    Anchor(float fx, float fy) {
        this.fx = fx;
        this.fy = fy;
    }

    /** The anchor of the third of the screen a point is in. */
    static Anchor nearest(float x, float y, float width, float height) {
        int column = x < width / 3f ? 0 : x > width * 2f / 3f ? 2 : 1;
        int row = y < height / 3f ? 0 : y > height * 2f / 3f ? 2 : 1;
        return values()[row * 3 + column];
    }

    static Anchor named(String name, Anchor otherwise) {
        try {
            return valueOf(name);
        } catch (RuntimeException unknown) {
            return otherwise;
        }
    }
}
