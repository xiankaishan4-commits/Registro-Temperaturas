package com.shanfoodsgroup.temperaturas;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;

/** A separate alarm, private to the selected store of this Beta installation. */
public final class CleaningReminder extends BroadcastReceiver {
    private static final String CHANNEL = "cleaning_pending_beta";
    private static final int ID = 407;

    static void update(Context ctx, String json) {
        try {
            JSONObject data = new JSONObject(json);
            data.getJSONArray("rules");
            data.getJSONArray("done");
            ctx.getSharedPreferences(CHANNEL,Context.MODE_PRIVATE).edit().putString("plan",json).apply();
            schedule(ctx,false);
        } catch (Exception ignored) { }
    }

    static boolean due(JSONObject r, LocalDate d) throws Exception {
        LocalDate anchor = LocalDate.parse(r.getString("start"));
        if (d.isBefore(anchor)) return false;
        switch (r.getString("frequency")) {
            case "daily": return true;
            case "weekly": return d.getDayOfWeek().getValue()%7 == r.getInt("weekday");
            case "monthly": return d.getDayOfMonth() == Math.min(r.getInt("monthday"),d.lengthOfMonth());
            case "annual": return d.getMonth() == anchor.getMonth()
                && d.getDayOfMonth() == Math.min(anchor.getDayOfMonth(),d.lengthOfMonth());
            case "interval": return ChronoUnit.DAYS.between(anchor,d) % r.getInt("interval") == 0;
            default: return false;
        }
    }

    @Override public void onReceive(Context ctx, Intent intent) { schedule(ctx,true); }

    static void schedule(Context ctx, boolean fire) {
        AlarmManager alarms = ctx.getSystemService(AlarmManager.class);
        NotificationManager notices = ctx.getSystemService(NotificationManager.class);
        if (alarms == null || notices == null) return;
        PendingIntent callback = PendingIntent.getBroadcast(ctx,ID,new Intent(ctx,CleaningReminder.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            String json = ctx.getSharedPreferences(CHANNEL,Context.MODE_PRIVATE).getString("plan","{}");
            JSONObject data = new JSONObject(json);
            if (!data.optBoolean("enabled")) {
                alarms.cancel(callback); notices.cancel(ID); return;
            }
            JSONArray rules = data.getJSONArray("rules"), done = data.getJSONArray("done");
            HashSet<String> checked = new HashSet<>();
            for (int i=0;i<done.length();i++) checked.add(done.getString(i));
            ZonedDateTime now = ZonedDateTime.now();
            LocalDate day = now.toLocalDate();
            long current = now.toInstant().toEpochMilli();
            long next = day.plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();
            long repeat = 60000L * Math.min(720, Math.max(5,data.optInt("repeat",30)));
            int count = 0;
            String revision = day.toString().compareTo(data.getString("tomorrow")) >= 0 ?
                data.getString("tomorrow") : data.getString("today");
            for (int i=0;i<rules.length();i++) {
                JSONObject r = rules.getJSONObject(i);
                if (!revision.equals(r.getString("from")) || !due(r,day)) continue;
                String key = r.getString("key");
                int sep = key.lastIndexOf('/');
                if (checked.contains(key.substring(0,sep)+"/"+day+key.substring(sep))) continue;
                long due = day.atTime(LocalTime.parse(r.getString("time"))).atZone(now.getZone()).toInstant().toEpochMilli();
                if (due <= current) {
                    count++;
                    due += ((current-due)/repeat+1)*repeat;
                }
                next = Math.min(next,due);
            }
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,callback);
            if (count==0) { notices.cancel(ID); return; }
            if (!fire) { notices.cancel(ID); return; }
            if (Build.VERSION.SDK_INT>=33 && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) return;
            notices.createNotificationChannel(new NotificationChannel(CHANNEL,"Limpieza pendiente",NotificationManager.IMPORTANCE_DEFAULT));
            PendingIntent open = PendingIntent.getActivity(ctx,408,
                new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            notices.notify(ID,new Notification.Builder(ctx,CHANNEL)
                .setContentTitle("Limpieza · BETA").setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentText(count+" tareas de limpieza pendientes de hoy.")
                .setContentIntent(open).setAutoCancel(true).build());
        } catch (Exception ex) { alarms.cancel(callback); notices.cancel(ID); }
    }
}
