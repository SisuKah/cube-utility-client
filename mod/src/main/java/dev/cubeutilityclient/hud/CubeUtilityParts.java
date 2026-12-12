package dev.cubeutilityclient.hud;

import dev.cubeutilityclient.CubeUtilityClient;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;

/**
 * Cube Utility's widgets, one part each. Cube Utility draws all of them in one HUD layer and
 * keeps every widget's place, size and visibility in its own settings (its own Edit HUD uses the
 * same ones), so these parts change those settings instead of moving the layer. Read by
 * reflection: if Cube Utility changes, its layer is simply moved as one part instead.
 */
final class CubeUtilityParts {
    private static Api api;
    private static boolean tried;
    private static final Map<String, Part> PARTS = new HashMap<>();
    /** The widgets as Cube Utility places them right now: those that draw, and those that would in a game. */
    private static final Map<String, Rect> LIVE = new HashMap<>(), PREVIEW = new HashMap<>();
    private static long placedAt;

    private CubeUtilityParts() {
    }

    private static final class Api {
        final Method get, hud, widgets, place, config, markDirty;
        final Method id, name, layout, owner, enabled;
        final Method placedWidget, placedX, placedY, placedW, placedH;
        final Method layoutScale, setScale, visible, setVisible, moveTo, reset;
        final Field anchor, x, y, defaultAnchor, defaultX, defaultY;

        Api() throws ReflectiveOperationException {
            Class<?> main = Class.forName("dev.cubeutility.CubeUtility");
            this.get = main.getMethod("get");
            this.hud = main.getMethod("hud");
            this.config = main.getMethod("config");
            this.markDirty = this.config.getReturnType().getMethod("markDirty");
            Class<?> manager = Class.forName("dev.cubeutility.hud.HudManager");
            this.widgets = manager.getMethod("widgets");
            this.place = manager.getMethod("place", Font.class, int.class, int.class, boolean.class);
            Class<?> widget = Class.forName("dev.cubeutility.hud.HudWidget");
            this.id = widget.getMethod("id");
            this.name = widget.getMethod("name");
            this.layout = widget.getMethod("layout");
            this.owner = widget.getMethod("owner");
            this.enabled = this.owner.getReturnType().getMethod("isEnabled");
            Class<?> placed = Class.forName("dev.cubeutility.hud.HudManager$Placed");
            this.placedWidget = placed.getMethod("widget");
            this.placedX = placed.getMethod("x");
            this.placedY = placed.getMethod("y");
            this.placedW = placed.getMethod("screenWidth");
            this.placedH = placed.getMethod("screenHeight");
            Class<?> layout = Class.forName("dev.cubeutility.hud.HudLayout");
            this.layoutScale = layout.getMethod("scale");
            this.setScale = layout.getMethod("setScale", int.class);
            this.visible = layout.getMethod("visible");
            this.setVisible = layout.getMethod("setVisible", boolean.class);
            this.moveTo = layout.getMethod("moveTo", int.class, int.class, int.class, int.class, int.class, int.class);
            this.reset = layout.getMethod("reset");
            this.anchor = field(layout, "anchor");
            this.x = field(layout, "x");
            this.y = field(layout, "y");
            this.defaultAnchor = field(layout, "defaultAnchor");
            this.defaultX = field(layout, "defaultX");
            this.defaultY = field(layout, "defaultY");
        }

        private static Field field(Class<?> type, String name) throws NoSuchFieldException {
            Field field = type.getDeclaredField(name);
            field.setAccessible(true);
            return field;
        }
    }

    /** Cube Utility is installed and its widgets can be reached. */
    static boolean available() {
        if (!tried) {
            tried = true;
            if (FabricLoader.getInstance().isModLoaded("cubeutility")) {
                try {
                    api = new Api();
                } catch (ReflectiveOperationException | LinkageError | RuntimeException error) {
                    CubeUtilityClient.LOGGER.warn("HUD editor: Cube Utility's widgets couldn't be reached; its HUD moves as one part", error);
                }
            }
        }
        return api != null;
    }

    private static Object call(Method method, Object target, Object... args) throws ReflectiveOperationException {
        return method.invoke(target, args);
    }

    private static void dirty() {
        try {
            call(api.markDirty, call(api.config, call(api.get, null)));
        } catch (ReflectiveOperationException | RuntimeException error) {
            CubeUtilityClient.LOGGER.warn("HUD editor: Cube Utility didn't save its widgets", error);
        }
    }

    /** Asks Cube Utility where its widgets are, at most once a frame. */
    private static void placeAll(float width, float height) {
        long now = System.nanoTime();
        if (now - placedAt < 8_000_000L) {
            return;
        }
        placedAt = now;
        LIVE.clear();
        PREVIEW.clear();
        if (Minecraft.getInstance().player == null || Minecraft.getInstance().level == null) {
            // Outside a world (the Mods page on the title screen) widgets have nothing to measure.
            return;
        }
        try {
            Object hud = call(api.hud, call(api.get, null));
            Font font = Minecraft.getInstance().font;
            for (boolean preview : new boolean[] {false, true}) {
                List<?> placed = (List<?>) call(api.place, hud, font, Math.round(width), Math.round(height), preview);
                for (Object one : placed) {
                    String id = (String) call(api.id, call(api.placedWidget, one));
                    Rect rect = new Rect(((Number) call(api.placedX, one)).floatValue(), ((Number) call(api.placedY, one)).floatValue(),
                            ((Number) call(api.placedW, one)).floatValue(), ((Number) call(api.placedH, one)).floatValue());
                    (preview ? PREVIEW : LIVE).put(id, rect);
                }
            }
        } catch (ReflectiveOperationException | RuntimeException | LinkageError error) {
            CubeUtilityClient.LOGGER.warn("HUD editor: couldn't ask Cube Utility where its widgets are", error);
        }
    }

    /** Every widget whose feature is on, as parts, in Cube Utility's own order. */
    static List<HudPart> parts(float width, float height) {
        List<HudPart> out = new ArrayList<>();
        if (!available()) {
            return out;
        }
        placeAll(width, height);
        try {
            Object hud = call(api.hud, call(api.get, null));
            for (Object widget : (List<?>) call(api.widgets, hud)) {
                if (!(Boolean) call(api.enabled, call(api.owner, widget))) {
                    continue;
                }
                String id = (String) call(api.id, widget);
                Part part = PARTS.computeIfAbsent(id, key -> new Part(key, widget));
                out.add(part);
            }
        } catch (ReflectiveOperationException | RuntimeException | LinkageError error) {
            CubeUtilityClient.LOGGER.warn("HUD editor: couldn't list Cube Utility's widgets", error);
        }
        return out;
    }

    /** One of Cube Utility's widgets. */
    private static final class Part extends HudPart {
        private final String id;
        private final Object widget;

        Part(String id, Object widget) {
            super("cubeutility:widget/" + id, name(widget, id), "Cube Utility");
            this.id = id;
            this.widget = widget;
        }

        private static String name(Object widget, String id) {
            try {
                return (String) call(api.name, widget);
            } catch (ReflectiveOperationException | RuntimeException error) {
                return id;
            }
        }

        private Object layout() throws ReflectiveOperationException {
            return call(api.layout, this.widget);
        }

        @Override
        Rect shown(float width, float height) {
            placeAll(width, height);
            Rect live = LIVE.get(this.id);
            return live != null ? live : PREVIEW.get(this.id);
        }

        @Override
        boolean live() {
            return LIVE.containsKey(this.id);
        }

        @Override
        public boolean hidden() {
            try {
                return !(Boolean) call(api.visible, this.layout());
            } catch (ReflectiveOperationException | RuntimeException error) {
                return false;
            }
        }

        @Override
        public void setHidden(boolean hidden) {
            try {
                call(api.setVisible, this.layout(), !hidden);
                placedAt = 0L;
                dirty();
            } catch (ReflectiveOperationException | RuntimeException error) {
                CubeUtilityClient.LOGGER.warn("HUD editor: couldn't hide or show {}", this.id, error);
            }
        }

        @Override
        float scale() {
            try {
                return ((Number) call(api.layoutScale, this.layout())).intValue() / 100f;
            } catch (ReflectiveOperationException | RuntimeException error) {
                return 1f;
            }
        }

        @Override
        void setScale(float scale) {
            try {
                call(api.setScale, this.layout(), Math.round(Math.max(this.minScale(), Math.min(this.maxScale(), scale)) * 20f) * 5);
                placedAt = 0L;
                dirty();
            } catch (ReflectiveOperationException | RuntimeException error) {
                CubeUtilityClient.LOGGER.warn("HUD editor: couldn't resize {}", this.id, error);
            }
        }

        @Override
        float maxScale() {
            return 3f;
        }

        @Override
        void moveTo(float left, float top, float width, float height) {
            Rect now = this.shown(width, height);
            if (now == null) {
                return;
            }
            Rect lands = now.moved(left, top).inside(width, height);
            try {
                call(api.moveTo, this.layout(), Math.round(lands.x()), Math.round(lands.y()), Math.round(lands.w()), Math.round(lands.h()), Math.round(width),
                        Math.round(height));
                placedAt = 0L;
                dirty();
            } catch (ReflectiveOperationException | RuntimeException error) {
                CubeUtilityClient.LOGGER.warn("HUD editor: couldn't move {}", this.id, error);
            }
        }

        @Override
        void reset() {
            try {
                call(api.reset, this.layout());
                placedAt = 0L;
                dirty();
            } catch (ReflectiveOperationException | RuntimeException error) {
                CubeUtilityClient.LOGGER.warn("HUD editor: couldn't reset {}", this.id, error);
            }
        }

        @Override
        public boolean isDefault() {
            try {
                Object layout = this.layout();
                return api.anchor.get(layout) == api.defaultAnchor.get(layout) && api.x.getInt(layout) == api.defaultX.getInt(layout)
                        && api.y.getInt(layout) == api.defaultY.getInt(layout) && ((Number) call(api.layoutScale, layout)).intValue() == 100
                        && (Boolean) call(api.visible, layout);
            } catch (ReflectiveOperationException | RuntimeException error) {
                return true;
            }
        }

        @Override
        boolean moved() {
            try {
                Object layout = this.layout();
                return api.anchor.get(layout) != api.defaultAnchor.get(layout) || api.x.getInt(layout) != api.defaultX.getInt(layout)
                        || api.y.getInt(layout) != api.defaultY.getInt(layout);
            } catch (ReflectiveOperationException | RuntimeException error) {
                return false;
            }
        }

        @Override
        boolean listed() {
            return true;
        }
    }
}
