package pk.zahi.water;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.CallLog;
import android.provider.ContactsContract;
import android.telephony.TelephonyManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * After every phone call ends, shows one notification about that number:
 *  - already a customer → name, udhaar, empty bottles (tap opens the khata)
 *  - not a customer     → "Customer banayein" (tap opens the new-customer form, name + number filled)
 * The app writes the customer list into CapacitorStorage/zw_cust_index; switch lives in zw_call_on.
 */
public class ZahiCallReceiver extends BroadcastReceiver {
    static final String CHANNEL = "zw_calls";
    static final String STORE = "CapacitorStorage";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (!TelephonyManager.ACTION_PHONE_STATE_CHANGED.equals(intent.getAction())) return;
        SharedPreferences cap = ctx.getSharedPreferences(STORE, Context.MODE_PRIVATE);
        if (!"1".equals(cap.getString("zw_call_on", "0"))) return;
        String state = intent.getStringExtra(TelephonyManager.EXTRA_STATE);
        // Both the manifest receiver and the service receiver may get the same broadcast: only one goes on.
        synchronized (ZahiCallReceiver.class) {
            SharedPreferences st = ctx.getSharedPreferences("zw_call_state", Context.MODE_PRIVATE);
            if (TelephonyManager.EXTRA_STATE_RINGING.equals(state) || TelephonyManager.EXTRA_STATE_OFFHOOK.equals(state)) {
                st.edit().putBoolean("inCall", true).commit();
                return;
            }
            if (!TelephonyManager.EXTRA_STATE_IDLE.equals(state) || !st.getBoolean("inCall", false)) return;
            st.edit().putBoolean("inCall", false).commit();
        }
        final PendingResult pending = goAsync();
        final Context app = ctx.getApplicationContext();
        // The call log entry is written a moment after the call ends.
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            new Thread(() -> {
                try { handleLastCall(app); } catch (Exception ignored) { }
                finally { pending.finish(); }
            }).start();
        }, 2500);
    }

    static String clean(String raw) {
        if (raw == null) return "";
        String d = raw.replaceAll("[^0-9+]", "");
        if (d.startsWith("+")) d = d.substring(1);
        if (d.startsWith("0092")) d = d.substring(4);
        if (d.startsWith("92") && d.length() == 12) d = "0" + d.substring(2);
        if (d.length() == 10 && d.startsWith("3")) d = "0" + d;
        return d;
    }

    static PendingIntent openApp(Context ctx, int req, String act, String phone, String name, String cid) {
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.setAction("pk.zahi.water.CALL_" + act + "_" + req);
        open.putExtra("zw_act", act);
        open.putExtra("zw_phone", phone);
        open.putExtra("zw_name", name == null ? "" : name);
        open.putExtra("zw_cid", cid);
        open.putExtra("zw_at", System.currentTimeMillis());
        return PendingIntent.getActivity(ctx, req, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void handleLastCall(Context ctx) {
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) return;
        String number = null, cachedName = null; long id = 0, date = 0; int type = 0;
        try (Cursor c = ctx.getContentResolver().query(CallLog.Calls.CONTENT_URI,
                new String[]{CallLog.Calls._ID, CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME, CallLog.Calls.TYPE, CallLog.Calls.DATE},
                null, null, CallLog.Calls.DATE + " DESC")) {
            if (c != null && c.moveToFirst()) {
                id = c.getLong(0); number = c.getString(1); cachedName = c.getString(2); type = c.getInt(3); date = c.getLong(4);
            }
        }
        if (number == null || number.trim().isEmpty()) return;
        if (System.currentTimeMillis() - date > 3 * 60 * 60 * 1000L) return;
        synchronized (ZahiCallReceiver.class) {
            SharedPreferences st = ctx.getSharedPreferences("zw_call_state", Context.MODE_PRIVATE);
            if (st.getLong("lastId", -1) == id) return;
            st.edit().putLong("lastId", id).commit();
        }

        String phone = clean(number);
        String contactName = cachedName;
        if ((contactName == null || contactName.isEmpty())
                && ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
            try (Cursor pc = ctx.getContentResolver().query(
                    Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number)),
                    new String[]{ContactsContract.PhoneLookup.DISPLAY_NAME}, null, null, null)) {
                if (pc != null && pc.moveToFirst()) contactName = pc.getString(0);
            } catch (Exception ignored) { }
        }

        JSONArray cust = null;
        try {
            String raw = ctx.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString("zw_cust_index", "");
            if (raw != null && !raw.isEmpty()) {
                JSONObject idx = new JSONObject(raw).optJSONObject("p");
                if (idx != null) cust = idx.optJSONArray(phone);
            }
        } catch (Exception ignored) { }

        String kind = type == CallLog.Calls.MISSED_TYPE ? "Missed call" : (type == CallLog.Calls.OUTGOING_TYPE ? "Aap ne call ki" : "Call aayi");
        String title, text, act, btn; String cid = "";
        if (cust != null) {
            // [name, udhaar, bottles, id, route]
            String name = cust.optString(0, phone);
            long due = cust.optLong(1, 0); long jars = cust.optLong(2, 0);
            cid = cust.optString(3, ""); String route = cust.optString(4, "");
            title = name + " · " + kind;
            StringBuilder b = new StringBuilder();
            b.append(due > 0 ? "Udhaar Rs " + String.format(java.util.Locale.US, "%,d", due) : "Koi udhaar nahi");
            b.append(" · Khali bottles ").append(jars);
            b.append(route.isEmpty() ? " · Route nahi" : " · " + route);
            text = b.toString(); act = "khata"; btn = "Khata kholein";
        } else {
            String who = (contactName != null && !contactName.isEmpty()) ? contactName + " (" + phone + ")" : phone;
            title = who + " · " + kind;
            text = "Yeh customer nahi hai. Tap kar ke customer banayein.";
            act = "new"; btn = "Customer banayein";
        }

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Call ke baad customer", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Har call ke baad batata hai ke number customer hai ya nahi");
            nm.createNotificationChannel(ch);
        }
        int req = (int) (id & 0x0fffffff);
        PendingIntent pi = openApp(ctx, req * 4, act, phone, contactName, cid);
        NotificationCompat.Builder nb = new NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.zw_ic_call)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setContentIntent(pi);
        boolean orderOn = !"0".equals(ctx.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString("zw_call_order", "1"));
        if (cust != null && orderOn) {
            nb.addAction(0, "Order likho", openApp(ctx, req * 4 + 1, "order", phone, contactName, cid));
            nb.addAction(0, "Khata", pi);
        } else if (cust != null) {
            nb.addAction(0, "Khata kholein", pi);
        } else {
            nb.addAction(0, btn, pi);
        }
        try {
            if (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                NotificationManagerCompat.from(ctx).notify(7700, nb.build());
            }
        } catch (SecurityException ignored) { }
    }
}
