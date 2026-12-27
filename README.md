# PDF Sahayak

Design by Dhiru

10 free PDF aur image tools. Sab kuch browser mein chalta hai, koi server nahi chahiye.

JPG to PDF, PDF to JPG, PDF Resize with Size, JPG File Resizer, Merge PDF, Split PDF, Word to PDF, Excel to PDF, JPG Merge, PDF Editor

## GitHub par live kaise karein

1. Zip file ko extract (unzip) kijiye.
2. github.com par login karke **New repository** banaiye (Public), jaise `pdf-tools`.
3. Repository mein **uploading an existing file** link par click kijiye (ya Add file > Upload files).
4. Extract kiye folder ke **andar ki saari files aur `lib` folder** drag karke chhodiye, phir **Commit changes**.
   `index.html` sabse bahar (root) mein dikhna chahiye.
5. **Settings > Pages** mein Source = **Deploy from a branch**, Branch = **main**, folder = **/(root)**, phir **Save**.
6. Kuch minute baad site yahan khulegi: `https://<aapka-username>.github.io/pdf-tools/`

Upload computer se karna aasaan hai.

## Naam badalna

`index.html` mein "PDF Sahayak" ko apne naam se badal dijiye.

## Limitations

- Word to PDF sirf `.docx` leta hai. Mushkil layout (text box, khaas font) thoda alag dikh sakta hai.
- Excel to PDF mein data table ke roop mein aata hai; rang, chart aur merged cells nahi aate.
- Word to PDF, Excel to PDF aur PDF Resize ke output mein text image ban jata hai (select/search nahi hoga).
- PDF Editor naya content jodta hai; pehle se likha text seedha edit nahi hota (Whiteout karke naya likhiye).
- Whiteout sirf dhakta hai, neeche ka text file mein rehta hai. Gupt jaankari mitane ke liye use na karein.
- Bahut badi files mobile par slow ho sakti hain.

## Libraries

pdf-lib, PDF.js, JSZip, html2canvas, docx-preview, SheetJS (`lib` folder mein, apne-apne open source license ke saath).
