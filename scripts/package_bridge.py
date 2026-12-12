from pathlib import Path
import zipfile
root=Path(__file__).resolve().parent.parent
out=root/'_site'/'etsy-chatgpt-bridge.zip'
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as archive:
    for path in sorted((root/'extension').iterdir()):
        if path.is_file() and path.suffix in {'.js','.json','.md'}:
            archive.write(path,path.name)
print('Packaged '+str(out.name))
