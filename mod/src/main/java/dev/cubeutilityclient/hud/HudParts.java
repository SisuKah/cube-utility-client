package dev.cubeutilityclient.hud;

import dev.cubeutilityclient.CubeUtilityClient;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElement;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
import net.fabricmc.fabric.impl.client.rendering.hud.HudElementRegistryImpl;
import net.fabricmc.fabric.impl.client.rendering.hud.HudLayer;
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.loader.api.ModContainer;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.navigation.ScreenRectangle;
import net.minecraft.resources.Identifier;

/**
 * Everything on the HUD the player can move, resize or hide, in one place, whichever mod draws
 * it: Minecraft's own parts and every other mod's HUD layers (through Fabric's HUD registry, so a
 * new mod needs no code), Cube Utility's widgets one by one (through its own settings), and the
 * two pack mods that draw outside the registry (Sodium Extra's FPS line and Toggle Sprint
 * Display), through mixins around their drawing.
 *
 * <p>Each frame, every part's drawing is measured where it lands; the next frame moves it from
 * there to where the player put it. The full-screen overlays (pumpkin, portal, vignette), the
 * crosshair, sleeping and the demo timer stay where Minecraft puts them.
 */
public final class HudParts {
    public static final String SODIUM_EXTRA = "sodium-extra:fps", SPRINT_DISPLAY = "toggle-sprint-display:hud";
    private static final String CUBE_UTILITY_LAYER = "cubeutility:hud";

    private static HudConfig config = new HudConfig();
    private static final Map<String, LayerPart> PARTS = new LinkedHashMap<>();
    private static final Map<Identifier, LayerPart> BY_LAYER = new HashMap<>();
    private static final Set<Identifier> WRAPPED = new HashSet<>();
    private static final Deque<LayerPart> CAPTURING = new ArrayDeque<>();
    /** True while a part draws, so GuiRenderState reports where its drawing lands. */
    public static boolean measuring;
    private static LayerPart tailPart;
    private static boolean tailHidden;
    private static int order;

    private HudParts() {
    }

    /** Minecraft's own parts, with their names and where Minecraft draws them. */
    private record Vanilla(String name, boolean always, LayerPart.Placeholder placeholder) {
    }

    private static final Map<String, Vanilla> VANILLA = new LinkedHashMap<>();

    static {
        VANILLA.put("minecraft:hotbar", new Vanilla("Hotbar", true, (w, h) -> new Rect(w / 2f - 91f, h - 22f, 182f, 22f)));
        VANILLA.put("minecraft:health_bar", new Vanilla("Health", true, (w, h) -> new Rect(w / 2f - 91f, h - 39f, 81f, 9f)));
        VANILLA.put("minecraft:armor_bar", new Vanilla("Armour", true, (w, h) -> new Rect(w / 2f - 91f, h - 49f, 81f, 9f)));
        VANILLA.put("minecraft:food_bar", new Vanilla("Hunger", true, (w, h) -> new Rect(w / 2f + 10f, h - 39f, 81f, 9f)));
        VANILLA.put("minecraft:air_bar", new Vanilla("Air bubbles", false, (w, h) -> new Rect(w / 2f + 10f, h - 49f, 81f, 9f)));
        VANILLA.put("minecraft:mount_health", new Vanilla("Mount health", false, (w, h) -> new Rect(w / 2f + 10f, h - 39f, 81f, 9f)));
        VANILLA.put("minecraft:experience", new Vanilla("Experience bar", true, (w, h) -> new Rect(w / 2f - 91f, h - 35f, 182f, 11f)));
        VANILLA.put("minecraft:held_item_tooltip", new Vanilla("Item name", true, (w, h) -> new Rect(w / 2f - 36f, h - 60f, 72f, 11f)));
        VANILLA.put("minecraft:mob_effects", new Vanilla("Effects", true, (w, h) -> new Rect(w - 50f, 1f, 49f, 24f)));
        VANILLA.put("minecraft:boss_bar", new Vanilla("Boss bar", true, (w, h) -> new Rect(w / 2f - 91f, 2f, 182f, 16f)));
        VANILLA.put("minecraft:scoreboard", new Vanilla("Scoreboard", true, (w, h) -> new Rect(w - 82f, h / 2f - 40f, 79f, 74f)));
        VANILLA.put("minecraft:overlay_message", new Vanilla("Action bar", true, (w, h) -> new Rect(w / 2f - 56f, h - 73f, 112f, 11f)));
        VANILLA.put("minecraft:title_and_subtitle", new Vanilla("Title", true, (w, h) -> new Rect(w / 2f - 96f, h / 2f - 42f, 192f, 68f)));
        VANILLA.put("minecraft:chat", new Vanilla("Chat", true, (w, h) -> new Rect(2f, h - 112f, 252f, 72f)));
        VANILLA.put("minecraft:player_list", new Vanilla("Tab list", true, (w, h) -> new Rect(w / 2f - 96f, 10f, 192f, 52f)));
    }

    /** Reads where the player put things. Called when the client starts. */
    public static void init() {
        config = HudConfig.load();
        if (FabricLoader.getInstance().isModLoaded("sodium-extra")) {
            part(SODIUM_EXTRA, "FPS counter", source("sodium-extra"));
        }
        if (FabricLoader.getInstance().isModLoaded("toggle-sprint-display")) {
            part(SPRINT_DISPLAY, "Sprint status", source("toggle-sprint-display"));
        }
    }

    /**
     * Wraps every HUD layer registered so far: Minecraft's and every mod's. Called once all mods
     * have started, and again whenever the editor opens, for layers added later.
     */
    public static void install() {
        try {
            List<Identifier> ids = new ArrayList<>();
            for (HudElementRegistryImpl.RootLayer root : HudElementRegistryImpl.ROOT_ELEMENTS.values()) {
                for (HudLayer layer : root.layers()) {
                    ids.add(layer.id());
                }
            }
            for (Identifier id : ids) {
                if (WRAPPED.contains(id)) {
                    continue;
                }
                String key = keyFor(id);
                if (key == null) {
                    continue;
                }
                LayerPart part = PARTS.get(key);
                if (part == null) {
                    part = layerPart(key, id);
                }
                LayerPart wrapping = part;
                HudElementRegistry.replaceElement(id, inner -> wrap(wrapping, inner));
                BY_LAYER.put(id, part);
                WRAPPED.add(id);
            }
        } catch (Throwable error) {
            CubeUtilityClient.LOGGER.warn("HUD editor: couldn't reach the HUD's layers; only Cube Utility's widgets can be moved", error);
        }
    }

    private static HudElement wrap(LayerPart part, HudElement inner) {
        return (graphics, deltaTracker) -> {
            if (!part.begin(graphics)) {
                return;
            }
            try {
                inner.extractRenderState(graphics, deltaTracker);
            } finally {
                part.end(graphics);
            }
        };
    }

    /** The part a layer belongs to, or null for layers that stay put. */
    private static String keyFor(Identifier id) {
        if ("minecraft".equals(id.getNamespace())) {
            return switch (id.getPath()) {
                case "hotbar", "spectator_menu" -> "minecraft:hotbar";
                case "info_bar", "info_bar_foreground", "experience_level" -> "minecraft:experience";
                case "held_item_tooltip", "spectator_tooltip" -> "minecraft:held_item_tooltip";
                case "armor_bar", "health_bar", "food_bar", "air_bar", "mount_health", "mob_effects", "boss_bar", "scoreboard", "overlay_message",
                        "title_and_subtitle", "chat", "player_list" -> id.toString();
                default -> null;
            };
        }
        if (CUBE_UTILITY_LAYER.equals(id.toString()) && CubeUtilityParts.available()) {
            return null;
        }
        return id.toString();
    }

    private static LayerPart layerPart(String key, Identifier id) {
        Vanilla vanilla = VANILLA.get(key);
        if (vanilla != null) {
            return part(key, vanilla.name, "Minecraft", vanilla.placeholder, vanilla.always);
        }
        String source = source(id.getNamespace());
        String path = id.getPath();
        boolean plain = path.equals("hud") || path.equals("main") || path.equals("overlay") || path.equals("modules") || path.equals("default");
        return part(key, plain ? source : source + " " + words(path), source, null, false);
    }

    private static LayerPart part(String key, String name, String source) {
        return part(key, name, source, null, false);
    }

    private static LayerPart part(String key, String name, String source, LayerPart.Placeholder placeholder, boolean always) {
        float[] seen = config.seen.get(key);
        LayerPart part = new LayerPart(key, name, source, order++, placeholder, always, config.parts.get(key),
                seen == null ? null : new Rect(seen[0], seen[1], seen[2], seen[3]));
        PARTS.put(key, part);
        return part;
    }

    /** A mod's name as players see it. */
    private static String source(String modId) {
        return FabricLoader.getInstance().getModContainer(modId).map(ModContainer::getMetadata).map(m -> m.getName()).orElse(words(modId));
    }

    /** "held_item" → "Held item". */
    private static String words(String id) {
        String spaced = id.replace('_', ' ').replace('-', ' ').replace('/', ' ').trim();
        return spaced.isEmpty() ? id : spaced.substring(0, 1).toUpperCase(Locale.ROOT) + spaced.substring(1);
    }

    // ------------------------------------------------------------------ each frame

    /** A frame starts: what each part drew in the last one is where it naturally sits now. */
    public static void frameStart() {
        for (LayerPart part : PARTS.values()) {
            part.frame();
        }
        if (!CAPTURING.isEmpty()) {
            // A part that didn't finish drawing (another mod threw): start clean.
            CAPTURING.clear();
            measuring = false;
        }
    }

    static void capture(LayerPart part) {
        CAPTURING.push(part);
        measuring = true;
    }

    static void release(LayerPart part) {
        if (!CAPTURING.isEmpty() && CAPTURING.peek() == part) {
            CAPTURING.pop();
        } else {
            CAPTURING.remove(part);
        }
        measuring = !CAPTURING.isEmpty();
    }

    /** Called by GuiRenderState for each thing drawn while a part draws. */
    public static void measure(ScreenRectangle bounds) {
        LayerPart part = CAPTURING.peek();
        if (part != null) {
            part.measured(bounds);
        }
    }

    /** Before a mod draws outside the HUD registry (Sodium Extra's FPS line). False to skip its drawing. */
    public static boolean enter(String key, GuiGraphicsExtractor graphics) {
        LayerPart part = PARTS.get(key);
        return part == null || part.begin(graphics);
    }

    public static void exit(String key, GuiGraphicsExtractor graphics) {
        LayerPart part = PARTS.get(key);
        if (part != null && CAPTURING.contains(part)) {
            part.end(graphics);
        }
    }

    /**
     * Toggle Sprint Display draws at the end of Minecraft's saving indicator. This runs just
     * before it there, and {@link #exitTail} just after the indicator returns. Its drawing can't
     * be skipped, so a hidden one is drawn far off screen.
     */
    public static void enterTail(GuiGraphicsExtractor graphics) {
        LayerPart part = PARTS.get(SPRINT_DISPLAY);
        if (part == null || tailPart != null) {
            return;
        }
        tailPart = part;
        tailHidden = !part.begin(graphics);
        if (tailHidden) {
            LayerPart.hideByMoving(graphics);
        }
    }

    public static void exitTail(GuiGraphicsExtractor graphics) {
        LayerPart part = tailPart;
        if (part == null) {
            return;
        }
        tailPart = null;
        if (tailHidden) {
            graphics.pose().popMatrix();
        } else {
            part.end(graphics);
        }
    }

    // ------------------------------------------------------------------ chat while typing

    /**
     * While the player types, the chat screen draws the chat itself instead of the HUD: it's drawn
     * where the player put it too (a hidden chat still shows while typing, where Minecraft puts it).
     */
    public static void typingChat(GuiGraphicsExtractor graphics, Runnable draw) {
        LayerPart chat = PARTS.get("minecraft:chat");
        if (chat == null || chat.hidden() || !chat.begin(graphics)) {
            draw.run();
            return;
        }
        try {
            draw.run();
        } finally {
            chat.end(graphics);
        }
    }

    /** A point on screen as the chat sees it (where it would be unmoved), for hovering and clicking a moved chat. */
    public static int[] chatPoint(int x, int y) {
        LayerPart chat = PARTS.get("minecraft:chat");
        if (chat == null || chat.hidden()) {
            return new int[] {x, y};
        }
        net.minecraft.client.Minecraft minecraft = net.minecraft.client.Minecraft.getInstance();
        float[] at = chat.toNatural(x, y, minecraft.getWindow().getGuiScaledWidth(), minecraft.getWindow().getGuiScaledHeight());
        return new int[] {Math.round(at[0]), Math.round(at[1])};
    }

    // ------------------------------------------------------------------ for the editor and the Mods page

    /** Every part worth showing, in a steady order: Minecraft's, Cube Utility's widgets, then other mods'. */
    public static List<HudPart> all(float width, float height) {
        install();
        List<HudPart> out = new ArrayList<>();
        List<LayerPart> layers = new ArrayList<>(PARTS.values());
        layers.removeIf(part -> !part.listed());
        layers.sort(Comparator.comparingInt((LayerPart part) -> VANILLA.containsKey(part.key) ? 0 : 1)
                .thenComparingInt(part -> VANILLA.containsKey(part.key) ? indexOf(part.key) : 0)
                .thenComparing(part -> part.source.toLowerCase(Locale.ROOT))
                .thenComparing(part -> part.name.toLowerCase(Locale.ROOT)));
        for (LayerPart part : layers) {
            if (VANILLA.containsKey(part.key)) {
                out.add(part);
            }
        }
        out.addAll(CubeUtilityParts.parts(width, height));
        for (LayerPart part : layers) {
            if (!VANILLA.containsKey(part.key)) {
                out.add(part);
            }
        }
        return out;
    }

    private static int indexOf(String key) {
        int i = 0;
        for (String known : VANILLA.keySet()) {
            if (known.equals(key)) {
                return i;
            }
            i++;
        }
        return i;
    }

    /** Writes where everything is (Cube Utility saves its own widgets). */
    public static void save() {
        Map<String, HudConfig.Placement> parts = new LinkedHashMap<>();
        Map<String, float[]> seen = new LinkedHashMap<>(config.seen);
        for (LayerPart part : PARTS.values()) {
            if (part.placement() != null && !part.placement().isDefault()) {
                parts.put(part.key, part.placement());
            }
            if (part.seen != null) {
                Rect r = part.seen;
                seen.put(part.key, new float[] {r.x(), r.y(), r.w(), r.h()});
            }
        }
        config.parts = parts;
        config.seen = seen;
        config.save();
    }

    /** Everything back where its mod puts it, at its own size, showing. */
    public static void resetAll(float width, float height) {
        for (HudPart part : all(width, height)) {
            part.reset();
        }
        for (LayerPart part : PARTS.values()) {
            part.reset();
        }
        save();
    }
}
