package dev.cubeutilityclient.mixin;

import io.netty.channel.ChannelHandlerContext;
import net.minecraft.network.Connection;
import net.minecraft.network.protocol.PacketFlow;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * The thread that reads and writes a server's packets runs at the game thread's priority, so
 * nothing else in the game (the culling thread, the garbage collector's own threads, the JIT)
 * gets the core first when a hit, knockback or position comes in or a click goes out. It sleeps
 * waiting for the network the rest of the time, so other work loses nothing. Minecraft already
 * gives its game thread that priority on PCs with more than four cores; Sodium keeps its chunk
 * builders below normal.
 */
@Mixin(Connection.class)
public abstract class ConnectionMixin {
    @Shadow
    public abstract PacketFlow getReceiving();

    @Shadow
    public abstract boolean isMemoryConnection();

    @Inject(method = "channelActive", at = @At("RETURN"))
    private void cubeutilityclient$networkThreadFirst(ChannelHandlerContext context, CallbackInfo ci) {
        if (this.getReceiving() == PacketFlow.CLIENTBOUND && !this.isMemoryConnection()) {
            Thread.currentThread().setPriority(Thread.MAX_PRIORITY);
        }
    }
}
