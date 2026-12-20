package com.linksim.bridge

import android.content.*
import android.provider.Telephony
import android.telecom.TelecomManager
import android.telephony.*
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import fi.iki.elonen.NanoHTTPD
import java.net.*
import java.util.concurrent.*

@Suppress("DEPRECATION")
class BridgeModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)
  private val pending = ConcurrentHashMap<String, ArrayBlockingQueue<String>>()
  private var server: NanoHTTPD? = null
  private var listener: BroadcastReceiver? = null

  private fun close() {
    listener?.let { context.unregisterReceiver(it) }
    listener = null
    pending.values.forEach { it.offer("") }
    server?.stop()
    server = null
  }

  override fun definition() = ModuleDefinition {
    Name("SimBridge")
    Events("request", "sms")
    AsyncFunction("stop") { close() }
    OnDestroy { close() }
    Function("respond") { id: String, body: String ->
      pending[id]?.offer(body) ?: false
    }
    Function("addresses") {
      NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp }
        .flatMap { it.inetAddresses.toList() }
        .filter { it is Inet4Address && it.isSiteLocalAddress }
        .mapNotNull { it.hostAddress }
    }
    AsyncFunction("start") { ip: String ->
      close()
      val http = object : NanoHTTPD(ip, 18741) {
        override fun serve(session: IHTTPSession): Response {
          fun reject() = newFixedLengthResponse(Response.Status.BAD_REQUEST, "text/plain", "")
          val size = session.headers["content-length"]?.toIntOrNull() ?: return reject()
          if (session.uri != "/v1" || session.method != Method.POST ||
              size !in 1..8192 || pending.size >= 6) return reject()
          val id = java.util.UUID.randomUUID().toString()
          val queue = ArrayBlockingQueue<String>(1)
          pending[id] = queue
          return try {
            val bytes = ByteArray(size)
            java.io.DataInputStream(session.inputStream).readFully(bytes)
            sendEvent("request", mapOf("id" to id, "body" to String(bytes, Charsets.UTF_8)))
            val answer = queue.poll(5, TimeUnit.SECONDS) ?: return reject()
            newFixedLengthResponse(Response.Status.OK, "application/json", answer)
          } finally { pending.remove(id) }
        }
      }
      http.start(6000, false)
      server = http
      val receiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context, intent: Intent) {
          if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
          val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent)
          if (parts.isNotEmpty()) sendEvent("sms", mapOf(
            "number" to (parts.first().originatingAddress ?: "Unknown"),
            "body" to parts.joinToString("") { it.messageBody.orEmpty() }
          ))
        }
      }
      val filter = IntentFilter(Telephony.Sms.Intents.SMS_RECEIVED_ACTION)
      if (Build.VERSION.SDK_INT >= 33)
        context.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
      else context.registerReceiver(receiver, filter)
      listener = receiver
    }
    Function("settings") {
      val intent = Intent().setClassName("com.android.settings","com.android.settings.TetherSettings")
      try { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
      catch (_: Exception) { context.startActivity(Intent(Settings.ACTION_WIRELESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
    Function("status") {
      val tel = context.getSystemService(TelephonyManager::class.java)
      mapOf("carrier" to tel.networkOperatorName, "call" to try { tel.callState } catch (_: SecurityException) { -1 })
    }
    Function("act") { action: String, number: String, body: String, requestId: String ->
      check(pending.containsKey(requestId)) { "Request expired" }
      val telecom = context.getSystemService(TelecomManager::class.java)
      when (action) {
        "send", "dial" -> {
          require(number.matches(Regex("[+]?[0-9]{7,15}")))
          if (action == "send") {
            require(body.isNotBlank() && body.length <= 480)
            val manager = SmsManager.getDefault()
            manager.sendMultipartTextMessage(number,null,manager.divideMessage(body),null,null)
          } else {
            require(appContext.currentActivity?.hasWindowFocus() == true)
            telecom.placeCall(Uri.fromParts("tel", number, null), android.os.Bundle())
          }
        }
        "answer" -> telecom.acceptRingingCall()
        "end" -> check(telecom.endCall())
        else -> error("Unsupported")
      }
      true
    }
  }
}
