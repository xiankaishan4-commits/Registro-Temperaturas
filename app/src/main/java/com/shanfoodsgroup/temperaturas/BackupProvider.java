package com.shanfoodsgroup.temperaturas;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.Objects;

/** Share-only content provider; files are private app cache files. */
public class BackupProvider extends ContentProvider {
    private File getFile(Uri uri) throws FileNotFoundException {
        String filename=uri.getLastPathSegment();
        if(filename==null||!filename.matches("export_[0-9]+_[a-zA-Z0-9_.-]{1,120}|verified_update_[0-9]+[.]apk"))
            throw new FileNotFoundException("Invalid name");
        File f=new File(Objects.requireNonNull(getContext()).getCacheDir(),filename);
        if(!f.isFile())throw new FileNotFoundException("File no longer available");
        return f;
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){
        String n=uri.toString();
        if(n.endsWith(".apk"))return "application/vnd.android.package-archive";
        if(n.endsWith(".pdf"))return "application/pdf";
        if(n.endsWith(".xlsx"))return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        if(n.endsWith(".csv"))return "text/csv";
        if(n.endsWith(".json"))return "application/json";
        return "application/zip";
    }
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] selectionArgs,String sortOrder){
        String[] columns=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;
        MatrixCursor cursor=new MatrixCursor(columns);
        Object[] values=new Object[columns.length];
        File f;try{f=getFile(uri);}catch(FileNotFoundException e){return cursor;}
        for(int i=0;i<columns.length;i++){
            if(OpenableColumns.DISPLAY_NAME.equals(columns[i]))values[i]=f.getName().replaceFirst("^export_[0-9]+_","");
            if(OpenableColumns.SIZE.equals(columns[i]))values[i]=f.length();
        }
        cursor.addRow(values);return cursor;
    }
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        if(!mode.equals("r"))throw new FileNotFoundException("Read only");
        return ParcelFileDescriptor.open(getFile(uri),ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues values,String selection,String[] selectionArgs){return 0;}
    @Override public int delete(Uri uri,String selection,String[] selectionArgs){return 0;}
}
