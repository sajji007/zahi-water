package pk.zahi.water;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** After the phone restarts (or the app is updated), start the call alert again if it was on. */
public class ZahiBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent == null ? "" : String.valueOf(intent.getAction());
        if (!Intent.ACTION_BOOT_COMPLETED.equals(a) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)
                && !"android.intent.action.QUICKBOOT_POWERON".equals(a)) return;
        if ("1".equals(ctx.getSharedPreferences(ZahiCallReceiver.STORE, Context.MODE_PRIVATE).getString("zw_call_on", "0"))) {
            ZahiCallService.start(ctx);
        }
    }
}
