package pk.zahi.water;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.telephony.TelephonyManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * Keeps a small "Call alert chalu hai" notification so the phone does not freeze the app,
 * and listens for calls itself as well (the manifest receiver remains as a backup).
 */
public class ZahiCallService extends Service {
    static final String CHANNEL = "zw_service";
    private ZahiCallReceiver receiver;

    public static void start(Context ctx) {
        try {
            Intent i = new Intent(ctx, ZahiCallService.class);
            ContextCompat.startForegroundService(ctx, i);
        } catch (Exception ignored) { }
    }

    public static void stop(Context ctx) {
        try { ctx.stopService(new Intent(ctx, ZahiCallService.class)); } catch (Exception ignored) { }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!"1".equals(getSharedPreferences(ZahiCallReceiver.STORE, MODE_PRIVATE).getString("zw_call_on", "0"))) {
            stopSelf();
            return START_NOT_STICKY;
        }
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Call alert chalu", NotificationManager.IMPORTANCE_MIN);
            ch.setDescription("Is se phone app ko band nahi karta, taake har call ke baad alert aaye");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 7710, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.zw_ic_call)
                .setContentTitle("Zahi Water · Call alert chalu hai")
                .setContentText("Har call ke baad customer ka alert aayega")
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setOngoing(true)
                .setShowWhen(false)
                .setContentIntent(pi)
                .build();
        try {
            int type = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0;
            ServiceCompat.startForeground(this, 7711, n, type);
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (receiver == null) {
            receiver = new ZahiCallReceiver();
            try {
                IntentFilter f = new IntentFilter(TelephonyManager.ACTION_PHONE_STATE_CHANGED);
                ContextCompat.registerReceiver(this, receiver, f, ContextCompat.RECEIVER_EXPORTED);
            } catch (Exception ignored) { receiver = null; }
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        if (receiver != null) {
            try { unregisterReceiver(receiver); } catch (Exception ignored) { }
            receiver = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
