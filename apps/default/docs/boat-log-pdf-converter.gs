/**
 * Boat Log PDF Receiver for Google Apps Script
 *
 * Receives a base64-encoded PDF from the Calypso Safety Portal app
 * and saves it directly to a Google Drive folder.
 *
 * How it works:
 *   1. Receives base64 PDF data via POST
 *   2. Decodes the base64 into a PDF blob
 *   3. Saves to the target Google Drive folder
 *
 * The client app handles all PDF generation — this script only persists.
 *
 * Deployment (3 minutes):
 *   1. Go to https://script.google.com → New Project
 *   2. Paste this entire file (replace the default myFunction)
 *   3. Enable Drive API: sidebar → Services → + → Drive API → Add
 *   4. Deploy → New deployment → gear → Web app
 *      Execute as: Me  |  Who has access: Anyone
 *   5. Click Deploy → Authorize → Copy the URL ending in /exec
 *   6. Paste that URL into src/config/drive.ts
 */

var FOLDER_ID = '1r87y0ko1kPeHSztN9VzuUomKIi8OTfPz';

function doPost(e) {
  var output = ContentService.createTextOutput();
  output.setMimeType(ContentService.MimeType.JSON);

  try {
    var data = JSON.parse(e.postData.contents);
    var pdfBase64 = data.pdfBase64;
    var fileName = data.fileName;
    var folderId = data.folderId;

    if (!pdfBase64 || !fileName) {
      return output.setContent(JSON.stringify({
        success: false,
        error: 'Missing required fields: pdfBase64 and fileName'
      }));
    }

    // Ensure .pdf extension
    var pdfName = fileName.replace(/\.pdf$/i, '') + '.pdf';
    var targetFolderId = folderId || FOLDER_ID;

    // ── Decode base64 → PDF blob ──────────────────────────────────────
    var pdfBytes = Utilities.base64Decode(pdfBase64);
    var pdfBlob = Utilities.newBlob(pdfBytes, 'application/pdf', pdfName);

    // ── Save to Drive ─────────────────────────────────────────────────
    var pdfFile = Drive.Files.insert(
      {
        title: pdfName,
        mimeType: 'application/pdf',
        parents: [{ id: targetFolderId }]
      },
      pdfBlob
    );

    return output.setContent(JSON.stringify({
      success: true,
      fileUrl: 'https://drive.google.com/file/d/' + pdfFile.id + '/view',
      fileId: pdfFile.id,
      fileName: pdfName
    }));

  } catch (error) {
    return output.setContent(JSON.stringify({
      success: false,
      error: error.toString()
    }));
  }
}

function doGet() {
  return ContentService
    .createTextOutput('Calypso Boat Log PDF Receiver - online')
    .setMimeType(ContentService.MimeType.TEXT);
}
