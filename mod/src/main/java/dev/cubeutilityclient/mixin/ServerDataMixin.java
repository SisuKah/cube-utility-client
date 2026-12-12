package dev.cubeutilityclient.mixin;

import com.llamalad7.mixinextras.injector.ModifyReturnValue;
import java.util.Locale;
import net.minecraft.client.multiplayer.ServerData;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;

/**
 * CubeCraft's resource pack loads without asking. Minecraft asks about a server's pack every time
 * its entry is still on "Prompt" (the default, and Quick Play's entry stays on it), so for
 * CubeCraft "Prompt" reads as "Enabled". A player who sets the entry to "Disabled" keeps that.
 */
@Mixin(ServerData.class)
public abstract class ServerDataMixin {
    @Shadow
    public String ip;

    @ModifyReturnValue(method = "getResourcePackStatus", at = @At("RETURN"))
    private ServerData.ServerPackStatus cubeutilityclient$acceptCubeCraftPack(ServerData.ServerPackStatus status) {
        return status == ServerData.ServerPackStatus.PROMPT && cubeutilityclient$isCubeCraft(ip)
                ? ServerData.ServerPackStatus.ENABLED
                : status;
    }

    private static boolean cubeutilityclient$isCubeCraft(String address) {
        if (address == null) {
            return false;
        }
        String host = address.trim().toLowerCase(Locale.ROOT);
        int colon = host.lastIndexOf(':');
        if (colon > 0) {
            host = host.substring(0, colon);
        }
        if (host.endsWith(".")) {
            host = host.substring(0, host.length() - 1);
        }
        return host.equals("cubecraft.net") || host.endsWith(".cubecraft.net");
    }
}
