package expo.modules.loopback

import java.io.IOException
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

class LoopbackServerTest {
  private val servers = mutableListOf<LoopbackServer>()
  private val sockets = mutableListOf<Socket>()

  private fun server(timeoutMs: Long = 60_000, readTimeoutMs: Long = 2_000) =
    LoopbackServer("/auth/callback", "robotbrain://signed-in?a=1&b=\"<", timeoutMs, readTimeoutMs)
      .also { servers += it }

  private fun connect(port: Int, host: InetAddress = InetAddress.getByName("127.0.0.1")) =
    Socket().also {
      sockets += it
      it.connect(InetSocketAddress(host, port), 2_000)
      it.soTimeout = 10_000
    }

  private fun send(socket: Socket, text: String): String {
    try {
      socket.getOutputStream().write(text.toByteArray())
      return socket.getInputStream().readBytes().decodeToString()
    } catch (_: java.net.SocketException) {
      // The server closed the connection with unread data.
      return ""
    }
  }

  private fun get(port: Int, target: String, method: String = "GET") =
    send(connect(port), "$method $target HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")

  private fun LoopbackServer.query() = callback.get(5, TimeUnit.SECONDS)

  private fun LoopbackServer.error(): String {
    val error = assertThrows(ExecutionException::class.java) { callback.get(5, TimeUnit.SECONDS) }
    return error.cause!!.message!!
  }

  private fun assertClosed(port: Int) {
    assertThrows(IOException::class.java) { connect(port) }
  }

  @After
  fun cleanUp() {
    sockets.forEach { it.close() }
    servers.forEach { it.stop() }
  }

  @Test
  fun returnsTheQueryAndClosesThePort() {
    val server = server()
    val answer = get(server.port, "/auth/callback?code=secret%20code&state=xyz")

    assertEquals("code=secret%20code&state=xyz", server.query())
    assertTrue(answer.startsWith("HTTP/1.1 200 OK\r\n"))
    assertTrue(answer.contains("Referrer-Policy: no-referrer"))
    assertTrue(answer.contains("Back to Robot Brain"))
    assertTrue(answer.contains("href=\"robotbrain://signed-in?a=1&amp;b=&quot;&lt;\""))
    assertFalse(answer.contains("secret"))
    assertFalse(answer.contains("xyz"))
    assertClosed(server.port)
  }

  @Test
  fun keepsWaitingAfterOtherRequests() {
    val server = server()
    for (target in listOf("/favicon.ico", "/", "/auth/callback/", "/auth/callbackx?code=1", "/AUTH/callback")) {
      assertTrue(target, get(server.port, target).startsWith("HTTP/1.1 404"))
    }
    assertTrue(get(server.port, "/auth/callback?code=1", "POST").startsWith("HTTP/1.1 404"))
    assertTrue(send(connect(server.port), "nonsense\r\n\r\n").startsWith("HTTP/1.1 404"))
    assertFalse(server.callback.isDone)

    get(server.port, "/auth/callback?code=2")
    assertEquals("code=2", server.query())
  }

  @Test
  fun anUnfinishedRequestDoesNotBlockAndIsDropped() {
    val server = server(readTimeoutMs = 3_000)
    val idle = connect(server.port)
    idle.getOutputStream().write("GET /auth/callback?code=partial".toByteArray())

    // Closed without an answer after the read timeout, without completing the callback.
    assertEquals(-1, idle.getInputStream().read())
    assertFalse(server.callback.isDone)

    connect(server.port).getOutputStream().write("GET /".toByteArray())
    val start = System.nanoTime()
    get(server.port, "/auth/callback?code=3")
    assertEquals("code=3", server.query())
    assertTrue(System.nanoTime() - start < TimeUnit.MILLISECONDS.toNanos(2_500))
  }

  @Test
  fun aTrickledRequestCannotExtendTheReadTimeout() {
    val server = server(readTimeoutMs = 500)
    val slow = connect(server.port)
    val start = System.nanoTime()
    try {
      repeat(40) {
        slow.getOutputStream().write('a'.code)
        Thread.sleep(100)
      }
    } catch (_: IOException) {
    }
    assertTrue(System.nanoTime() - start < TimeUnit.SECONDS.toNanos(3))
  }

  @Test
  fun manyIdleConnectionsDoNotShutOutTheCallback() {
    val server = server(readTimeoutMs = 30_000)
    repeat(30) { connect(server.port) }

    get(server.port, "/auth/callback?code=4")
    assertEquals("code=4", server.query())
  }

  @Test
  fun rejectsAnOversizedRequest() {
    val server = server()
    val answer = get(server.port, "/auth/callback?code=" + "a".repeat(20_000))

    assertFalse(answer.startsWith("HTTP/1.1 200"))
    assertFalse(server.callback.isDone)
    get(server.port, "/auth/callback?code=5")
    assertEquals("code=5", server.query())
  }

  @Test
  fun stopFailsTheCallbackAndClosesThePortAndConnections() {
    val server = server(readTimeoutMs = 30_000)
    val idle = connect(server.port)
    Thread.sleep(100)

    server.stop()

    assertEquals("The sign-in callback was stopped.", server.error())
    assertClosed(server.port)
    val read = try { idle.getInputStream().read() } catch (_: java.net.SocketException) { -1 }
    assertEquals(-1, read)
    server.stop()
  }

  @Test
  fun aSecondStartStopsTheFirst() {
    val slot = LoopbackSlot()
    val (firstId, first) = slot.start("/auth/callback", "robotbrain://a")
    servers += first
    val (secondId, second) = slot.start("/auth/callback", "robotbrain://a")
    servers += second

    assertEquals("The sign-in callback was stopped.", first.error())
    assertClosed(first.port)
    assertNull(slot.get(firstId))

    // A late stop for the first start leaves the second running.
    slot.stop(firstId)
    get(second.port, "/auth/callback?code=6")
    assertEquals("code=6", second.query())

    slot.stop(secondId)
  }

  @Test
  fun timesOutAndClosesThePort() {
    val server = server(timeoutMs = 300)

    assertEquals("Timed out waiting for the sign-in callback.", server.error())
    assertClosed(server.port)
  }

  @Test
  fun listensOnTheLoopbackAddressOnly() {
    val server = server()
    assertEquals("127.0.0.1", server.address.hostAddress)

    val other = NetworkInterface.getNetworkInterfaces().toList()
      .filter { it.isUp && !it.isLoopback }
      .flatMap { it.inetAddresses.toList() }
      .filterIsInstance<Inet4Address>()
    assumeTrue("no other IPv4 address on this machine", other.isNotEmpty())
    for (address in other) {
      assertThrows(IOException::class.java) { connect(server.port, address) }
    }
  }
}
