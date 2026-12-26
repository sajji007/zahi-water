package pk.zahi.water;

import android.Manifest;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.PowerManager;
import android.provider.Settings;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;

/** Home screen widget refresh + the after-call notification permissions. */
@CapacitorPlugin(name = "ZahiWidget")
public class ZahiWidgetPlugin extends Plugin {
    @PluginMethod
    public void refresh(PluginCall call) {
        try {
            Context ctx = getContext();
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, ZahiWidgetProvider.class));
            for (int id : ids) {
                ZahiWidgetProvider.draw(ctx, mgr, id);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    private String[] callPerms() {
        List<String> p = new ArrayList<>();
        p.add(Manifest.permission.READ_PHONE_STATE);
        p.add(Manifest.permission.READ_CALL_LOG);
        p.add(Manifest.permission.READ_CONTACTS);
        if (Build.VERSION.SDK_INT >= 33) p.add(Manifest.permission.POST_NOTIFICATIONS);
        return p.toArray(new String[0]);
    }

    @PluginMethod
    public void callStatus(PluginCall call) {
        boolean ok = true;
        for (String p : callPerms()) {
            if (ContextCompat.checkSelfPermission(getContext(), p) != PackageManager.PERMISSION_GRANTED) ok = false;
        }
        JSObject r = new JSObject();
        r.put("granted", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void callRequest(PluginCall call) {
        try {
            ActivityCompat.requestPermissions(getActivity(), callPerms(), 7701);
        } catch (Exception ignored) { }
        call.resolve();
    }

    @PluginMethod
    public void serviceStart(PluginCall call) {
        ZahiCallService.start(getContext());
        call.resolve();
    }

    @PluginMethod
    public void serviceStop(PluginCall call) {
        ZahiCallService.stop(getContext());
        call.resolve();
    }

    /** Is the app already free from battery limits? */
    @PluginMethod
    public void batteryStatus(PluginCall call) {
        boolean free = true;
        try {
            if (Build.VERSION.SDK_INT >= 23) {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                free = pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
            }
        } catch (Exception ignored) { }
        JSObject r = new JSObject();
        r.put("free", free);
        call.resolve(r);
    }

    @PluginMethod
    public void openBattery(PluginCall call) {
        Context ctx = getContext();
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + ctx.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception e) {
            openDetails(ctx);
        }
        call.resolve();
    }

    /** Phone maker's "Autostart" page (Vivo, Oppo, Xiaomi, Realme…); falls back to the app's settings. */
    @PluginMethod
    public void openAutostart(PluginCall call) {
        Context ctx = getContext();
        String[][] pages = {
            {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
            {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"},
            {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
            {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
            {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
            {"com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"},
            {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
            {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
            {"com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"}
        };
        boolean opened = false;
        for (String[] pg : pages) {
            try {
                Intent i = new Intent();
                i.setClassName(pg[0], pg[1]);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (i.resolveActivity(ctx.getPackageManager()) != null) {
                    ctx.startActivity(i);
                    opened = true;
                    break;
                }
            } catch (Exception ignored) { }
        }
        if (!opened) openDetails(ctx);
        JSObject r = new JSObject();
        r.put("maker", opened);
        call.resolve(r);
    }

    private void openDetails(Context ctx) {
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception ignored) { }
    }
}
