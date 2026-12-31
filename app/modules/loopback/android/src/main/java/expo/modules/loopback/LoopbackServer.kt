package expo.modules.loopback

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

private const val MAX_REQUEST_BYTES = 16 * 1024
private const val MAX_CONNECTIONS = 8

/**
 * Listens on the IPv4 loopback address for one GET to [path]. [callback] completes with its query
 * string, or fails on [stop] and after [timeoutMs]. The port is closed before it completes.
 */
class LoopbackServer(
  private val path: String,
  private val returnUrl: String,
  private val timeoutMs: Long = 10 * 60_000L,
  private val readTimeoutMs: Long = 5_000L,
) {
  val callback = CompletableFuture<String>()

  private val server = ServerSocket(0, 16, InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1)))
  private val clients = ArrayDeque<Socket>()
  private val finished = AtomicBoolean()

  val port: Int = server.localPort
  val address: InetAddress = server.inetAddress

  private val acceptor = thread(name = "loopback-accept", isDaemon = true) { accept() }

  fun stop() {
    if (!finished.compareAndSet(false, true)) return
    closeServer()
    closeClients()
    callback.completeExceptionally(IOException("The sign-in callback was stopped."))
  }

  private fun accept() {
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
    var failure = "The sign-in callback stopped listening."
    while (!server.isClosed) {
      val left = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())
      if (left <= 0) {
        failure = "Timed out waiting for the sign-in callback."
        break
      }
      try {
        server.soTimeout = left.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        admit(server.accept())
      } catch (_: SocketTimeoutException) {
      } catch (_: IOException) {
        break
      }
    }
    if (finished.compareAndSet(false, true)) {
      closeServer()
      closeClients()
      callback.completeExceptionally(IOException(failure))
    }
  }

  // Dropping the oldest connection keeps idle ones from shutting out the browser.
  private fun admit(client: Socket) {
    synchronized(clients) {
      if (finished.get()) return client.close()
      if (clients.size >= MAX_CONNECTIONS) clients.removeFirst().close()
      clients.addLast(client)
    }
    thread(name = "loopback-request", isDaemon = true) {
      try {
        serve(client)
      } catch (_: IOException) {
      } finally {
        synchronized(clients) { clients.remove(client) }
        client.close()
      }
    }
  }

  private fun serve(client: Socket) {
    val target = readTarget(client) ?: return respond(client, "404 Not Found", "")
    if (target.substringBefore('?') != path || !finished.compareAndSet(false, true)) {
      return respond(client, "404 Not Found", "")
    }
    closeServer()
    try {
      respond(client, "200 OK", page())
    } finally {
      synchronized(clients) { clients.remove(client) }
      client.close()
      closeClients()
      callback.complete(target.substringAfter('?', ""))
    }
  }

  /** The target of a complete GET request, or null for anything else. */
  private fun readTarget(client: Socket): String? {
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(readTimeoutMs)
    val input = client.getInputStream()
    val request = ByteArrayOutputStream()
    val buffer = ByteArray(1024)
    var head = ""
    while (!head.contains("\r\n\r\n")) {
      // A limit on the whole request, which a sender of single bytes cannot extend.
      val left = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())
      if (left <= 0 || request.size() >= MAX_REQUEST_BYTES) return null
      client.soTimeout = left.toInt().coerceAtLeast(1)
      val count = input.read(buffer, 0, minOf(buffer.size, MAX_REQUEST_BYTES - request.size()))
      if (count < 0) return null
      request.write(buffer, 0, count)
      head = request.toString("ISO-8859-1")
    }
    val line = head.substringBefore("\r\n").split(' ')
    if (line.size != 3 || line[0] != "GET" || !line[2].startsWith("HTTP/1.")) return null
    return line[1]
  }

  private fun respond(client: Socket, status: String, body: String) {
    val bytes = body.toByteArray()
    val headers = "HTTP/1.1 $status\r\n" +
      "Content-Type: text/html; charset=utf-8\r\n" +
      "Content-Length: ${bytes.size}\r\n" +
      "Cache-Control: no-store\r\n" +
      "Referrer-Policy: no-referrer\r\n" +
      "Connection: close\r\n\r\n"
    client.getOutputStream().apply {
      write(headers.toByteArray() + bytes)
      flush()
    }
  }

  // Browsers can block a redirect to an app without a tap, so the page also has a button.
  private fun page(): String {
    val url = returnUrl.replace("&", "&amp;").replace("\"", "&quot;").replace("<", "&lt;")
      .replace(">", "&gt;").replace("'", "&#39;")
    return """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0;url=$url">
<title>Robot Brain</title>
<style>
body { font-family: sans-serif; text-align: center; padding: 3em 1em; }
a { display: inline-block; padding: 1em 2em; border-radius: 0.5em; background: #1a5fb4; color: #fff; text-decoration: none; }
</style>
</head>
<body>
<p>Return to the app to finish signing in.</p>
<p><a href="$url">Back to Robot Brain</a></p>
</body>
</html>
"""
  }

  private fun closeServer() {
    server.close()
    // The port is only released once the blocked accept has returned.
    if (Thread.currentThread() !== acceptor) acceptor.join(1_000)
  }

  private fun closeClients() {
    synchronized(clients) {
      clients.forEach { it.close() }
      clients.clear()
    }
  }
}

/** Holds the one server that may run. Starting another stops it. */
class LoopbackSlot {
  private var server: LoopbackServer? = null
  private var id = 0

  @Synchronized
  fun start(path: String, returnUrl: String): Pair<Int, LoopbackServer> {
    stop()
    val started = LoopbackServer(path, returnUrl)
    server = started
    return ++id to started
  }

  /** Null if a later start has replaced the server with this id. */
  @Synchronized
  fun get(requested: Int): LoopbackServer? = server.takeIf { requested == id }

  @Synchronized
  fun stop() {
    server?.stop()
  }

  @Synchronized
  fun stop(requested: Int) {
    get(requested)?.stop()
  }
}
