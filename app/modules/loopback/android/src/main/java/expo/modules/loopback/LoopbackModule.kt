package expo.modules.loopback

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LoopbackModule : Module() {
  private val slot = LoopbackSlot()

  override fun definition() = ModuleDefinition {
    Name("Loopback")

    AsyncFunction("start") { path: String, returnUrl: String ->
      val (id, server) = slot.start(path, returnUrl)
      mapOf("id" to id, "port" to server.port)
    }

    // Settled from the server's threads, so neither depends on JavaScript timers, which React
    // Native pauses while the browser is in front.
    AsyncFunction("wait") { requested: Int, promise: Promise ->
      val current = slot.get(requested)
      if (current == null) {
        promise.reject("ERR_LOOPBACK", "The sign-in callback was stopped.", null)
      } else {
        current.callback.whenComplete { query, error ->
          if (error == null) promise.resolve(query)
          else promise.reject("ERR_LOOPBACK", error.message, null)
        }
      }
    }

    AsyncFunction("stop") { requested: Int ->
      slot.stop(requested)
    }

    OnDestroy {
      slot.stop()
    }
  }
}
