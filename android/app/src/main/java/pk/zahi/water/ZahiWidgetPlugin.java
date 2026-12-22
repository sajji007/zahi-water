package pk.zahi.water;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lets the app ask the home screen widget to redraw after it saves new numbers. */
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
}
