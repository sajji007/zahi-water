package pk.zahi.water;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import org.json.JSONObject;

/** Home screen widget: today's sale, homes left and cash in hand (numbers saved by the app). */
public class ZahiWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) draw(context, mgr, id);
    }

    static void draw(Context context, AppWidgetManager mgr, int id) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.zahi_widget);
        String sale = "—", left = "—", cash = "—", title = "Zahi Water", when = "App kholein";
        try {
            SharedPreferences prefs = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
            String raw = prefs.getString("zw_widget", null);
            if (raw != null) {
                JSONObject o = new JSONObject(raw);
                sale = o.optString("sale", sale);
                left = o.optString("left", left);
                cash = o.optString("cash", cash);
                title = o.optString("title", title);
                when = o.optString("when", when);
            }
        } catch (Exception ignored) { }
        v.setTextViewText(R.id.zw_title, title);
        v.setTextViewText(R.id.zw_sale, sale);
        v.setTextViewText(R.id.zw_left, left);
        v.setTextViewText(R.id.zw_cash, cash);
        v.setTextViewText(R.id.zw_when, when);
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.zw_root, pi);
        mgr.updateAppWidget(id, v);
    }
}
