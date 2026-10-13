/* eslint-disable no-await-in-loop */
import { LightningElement, api, track } from "lwc";
import {
  createRecord,
  updateRecord,
  unstable_createContentDocumentAndVersion
} from "lightning/uiRecordApi";
import { processImage } from "lightning/mediaUtils";
import { getLocationService } from "lightning/mobileCapabilities";
import {
  log,
  debug,
  IMAGE_EXT,
  isNullOrEmpty,
  ToastTypes,
  dataURLtoFile
} from "c/utilsImageCapture";

const LOCATION_WAIT_MS = 2500;

export default class ImageCapture extends LightningElement {
  // This allows the component to be placed on a record page, or other record
  // context, and receive the record's ID when it runs
  @api
  recordId;

  @api
  objectApiName;

  @api
  otherRecordId; // Id of another record to which the image will be uploaded

  /** Camera only — no gallery/file picker. */
  @api
  useCameraOnly = false;

  /** Hide Add to Record; parent calls uploadPendingImages() itself (e.g. on its own Save). */
  @api
  deferUpload = false;

  /** Upload the original file without lightning/mediaUtils compression. */
  @api
  disableCompression = false;

  /** Title prefix stamped on ContentVersion, e.g. "Site Visit" -> Site_Visit_1.jpg. */
  @api
  imagesName;

  /** Do not write Image_DateTime__c / Image_Geolocation__c on ContentVersion. */
  @api
  skipCaptureMetadata = false;

  @track
  allImagesData = [];

  compressionOptions = {
    compressionEnabled: true,
    resizeMode: "contain",
    resizeStrategy: "reduce",
    targetWidth: 768,
    targetHeight: 768,
    compressionQuality: 0.75,
    imageSmoothingEnabled: true,
    preserveTransparency: false,
    backgroundColor: "white"
  };

  nextId = 0;

  isReading = false;
  selectedImageInfo;

  get isImageSelected() {
    return this.selectedImageInfo != null;
  }

  _previewOpen = false;

  get shellClass() {
    return this.isImageSelected
      ? "image-capture-shell image-capture-shell_overlay"
      : "image-capture-shell";
  }

  @api
  get pendingImageCount() {
    return this.allImagesData.length;
  }

  isUploading = false;
  toastType = null;
  numPhotosToUpload = 0;
  numSuccessfullyUploadedPhotos = 0;

  get numFailedUploadPhotos() {
    return this.numPhotosToUpload - this.numSuccessfullyUploadedPhotos;
  }

  get shouldShowToast() {
    return this.toastType == null ? false : true;
  }

  hideToast() {
    this.toastType = null;
  }

  get toastMessage() {
    switch (this.toastType) {
      case ToastTypes.Success: {
        const imageString =
          this.numPhotosToUpload > 1 ? "images were" : "image was";
        return `${this.numPhotosToUpload} ${imageString} added to the record.`;
      }
      case ToastTypes.Error: {
        return "We couldn't add the images to the record. Try again.";
      }
      case ToastTypes.Warning: {
        return `We couldn't add ${this.numFailedUploadPhotos}/${this.numPhotosToUpload} images to the record. Try again or contact your admin for help.`;
      }
      default: {
        return "";
      }
    }
  }

  connectedCallback() {
    debug(`Working on ${this.objectApiName} with Id '${this.recordId}'`);
  }

  disconnectedCallback() {
    this._previewOpen = false;
    try {
      this.classList.remove("image-capture-editor-open");
    } catch (e) {
      // Field Service / Locker may block host classList.
    }
    this.setOverlayBusy(false);
  }

  async handleImagesSelected(event) {
    const files = event.detail;
    const numFiles = files.length;
    const compressionEnabled = this.compressionOptions.compressionEnabled;
    log(
      `Reading ${
        compressionEnabled ? "and compressing " : ""
      }${numFiles} images`
    );

    this.isReading = true;
    this.syncPhotoOverlay();
    this.hideToast();
    const locationPromise = this.readDeviceLocation();

    try {
      for (let i = 0; i < numFiles; i++) {
        let file = files[i];

        let blob;
        if (compressionEnabled && !this.disableCompression) {
          try {
            blob = await processImage(file, this.compressionOptions);
          } catch (compressionError) {
            log(`processImage skipped: ${compressionError?.message || compressionError}`);
            blob = file;
          }
        } else {
          blob = file;
        }

        let data = await this.readFile(blob);
        let metadata = await this.readMetadata(file);
        const location = await locationPromise;
        metadata.latitude = location.latitude;
        metadata.longitude = location.longitude;
        metadata.capturedAt = location.capturedAt;

        this.allImagesData = [
          ...this.allImagesData,
          {
            id: this.nextId++,
            data: data,
            description: "",
            editedImageInfo: {},
            metadata: metadata
          }
        ];
      }
    } catch (readError) {
      log(`Failed to read images: ${readError?.message || readError}`);
    } finally {
      this.isReading = false;
      this.syncPhotoOverlay();
    }
  }

  /**
   * GPS is optional metadata. Do not block Use Photo on a hanging
   * getCurrentPosition after the camera (common on Field Service iOS).
   * https://developer.salesforce.com/docs/platform/lwc/guide/reference-lightning-locationservice.html
   */
  readDeviceLocation() {
    const capturedAt = new Date().toISOString();
    const empty = { capturedAt };
    return Promise.race([
      this.requestDeviceLocation(capturedAt),
      new Promise((resolve) => {
        // eslint-disable-next-line @lwc/lwc/no-async-operation
        setTimeout(() => resolve(empty), LOCATION_WAIT_MS);
      })
    ]).catch(() => empty);
  }

  requestDeviceLocation(capturedAt) {
    return new Promise((resolve) => {
      try {
        const service = getLocationService();
        if (service?.isAvailable()) {
          service
            .getCurrentPosition({ enableHighAccuracy: false })
            .then((position) => {
              resolve({
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                capturedAt
              });
            })
            .catch(() => resolve({ capturedAt }));
          return;
        }
      } catch (e) {
        // LocationService is not available in this runtime.
      }
      if (!navigator.geolocation) {
        resolve({ capturedAt });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            capturedAt
          });
        },
        () => resolve({ capturedAt }),
        { enableHighAccuracy: false, timeout: 2000, maximumAge: 60000 }
      );
    });
  }

  setOverlayBusy(busy) {
    this.dispatchEvent(
      new CustomEvent("photobusy", {
        bubbles: true,
        composed: true,
        detail: { busy: !!busy }
      })
    );
  }

  /**
   * Hide docked Cancel/Save only while Crop/Draw/preview is open.
   * File read must not set photobusy — parents may use it to hide their
   * own docked buttons, which would also hide Add to Record.
   * https://developer.salesforce.com/docs/platform/lwc/guide/create-components-events.html
   */
  syncPhotoOverlay() {
    const editorOpen = this.isImageSelected || this._previewOpen;
    try {
      this.classList.toggle("image-capture-editor-open", editorOpen);
    } catch (e) {
      // Field Service / Locker may block host classList.
    }
    this.setOverlayBusy(editorOpen);
  }

  handlePreviewOpen(event) {
    this._previewOpen = !!event.detail?.open;
    this.syncPhotoOverlay();
  }

  // Read image data from a file selected in a browser.
  // This is standard JavaScript, not unique to LWC.
  readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = (ev) => {
        resolve(ev.target.result);
      };
      reader.onerror = () => {
        reject(
          `There was an error reading file: '${file.name}', error: ${reader.error}`
        );
      };

      try {
        reader.readAsDataURL(file);
      } catch (err) {
        reject(new Error("Unable to read the input data."));
      }
    });
  }

  readMetadata(file) {
    return new Promise((resolve) => {
      const fullFileName = file.name;
      const ext = fullFileName.slice(
        (Math.max(0, fullFileName.lastIndexOf(".")) || Infinity) + 1
      );
      const fileNameWithoutExt = fullFileName.substring(
        0,
        fullFileName.length - ext.length - (ext ? 1 : 0)
      );

      const metadata = {
        fileName: fileNameWithoutExt,
        ext: ext,
        edited: false
      };

      debug(`Metadata for '${fullFileName}': ${JSON.stringify(metadata)}`);
      resolve(metadata);
    });
  }

  handleAnnotateImage(event) {
    const selectedIndex = parseInt(event.detail, 10);
    debug(`Annotating image #${selectedIndex}`);

    for (const item of this.allImagesData) {
      if (item.id === selectedIndex) {
        this._previewOpen = false;
        this.selectedImageInfo = item;
        break;
      }
    }
    this.syncPhotoOverlay();
  }

  handleSaveAnnotatedImage(event) {
    debug("Saving annotated image!");
    const savedData = event.detail;
    this.selectedImageInfo.data = savedData.imageData;
    this.selectedImageInfo.editedImageInfo = savedData.editedImageInfo;
    this.selectedImageInfo.metadata.edited = true;
    this.selectedImageInfo = null;
    this.syncPhotoOverlay();
  }

  handleImageDiscarded() {
    debug("Discarded annotated image!");
    this.selectedImageInfo = null;
    this.syncPhotoOverlay();
  }

  handleDeleteImage(event) {
    const idToDelete = event.detail;
    this.deleteImageById(idToDelete);
    this.selectedImageInfo = null;
    this.syncPhotoOverlay();
  }

  deleteImageById(id) {
    debug(`Deleteing image #${id}`);

    let index = 0;
    for (const item of this.allImagesData) {
      if (item.id === id) {
        this.allImagesData.splice(index, 1);
        break;
      }
      index++;
    }
  }

  /**
   * Upload pending photos and return how many landed on the record.
   * Parents using deferUpload call this from their own Save; otherwise Add to Record calls it.
   * https://developer.salesforce.com/docs/atlas.en-us.uiapi.meta/uiapi/ui_api_features_records_create.htm
   * @returns {Promise<number>}
   */
  @api
  async uploadPendingImages() {
    if (!this.allImagesData.length) {
      return 0;
    }
    this.hideToast();
    this.isUploading = true;
    this.syncPhotoOverlay();
    try {
      await this.uploadAllPhotos();
      const count = this.numSuccessfullyUploadedPhotos;
      this.allImagesData = [];
      log(`Successfully uploaded ${count} photos!`);
      if (!this.deferUpload) {
        this.toastType = ToastTypes.Success;
        this.dispatchEvent(
          new CustomEvent("imagesuploaded", {
            detail: { count }
          })
        );
      }
      return count;
    } catch (e) {
      if (e.message) {
        log(`Failed to upload photos: ${e.message}`);
        debug(`Stacktrace:\n${e.stack}`);
      } else {
        log(`Failed to upload photos: ${JSON.stringify(e)}`);
        console.dir(e);
      }
      if (!this.deferUpload) {
        if (
          this.numPhotosToUpload > 1 &&
          this.numSuccessfullyUploadedPhotos > 0
        ) {
          this.toastType = ToastTypes.Warning;
        } else {
          this.toastType = ToastTypes.Error;
        }
      }
      throw e instanceof Error ? e : new Error("Unable to upload photos.");
    } finally {
      this.isUploading = false;
      this.syncPhotoOverlay();
    }
  }

  async handleUploadRequested() {
    try {
      await this.uploadPendingImages();
    } catch {
      // Toast is set in uploadPendingImages for the Add to Record path.
    }
  }

  async uploadAllPhotos() {
    this.numPhotosToUpload = this.allImagesData.length;
    this.numSuccessfullyUploadedPhotos = 0;

    log(`Uploading ${this.numPhotosToUpload} photos...`);

    // Make a copy of allImagesData to loop over it, because we modify allImagesData
    let allImagesCopy = [...this.allImagesData];

    for (const item of allImagesCopy) {
      const fullFileName = this.getFullFileName(item);
      const description = item.editedImageInfo.description || item.description;
      await this.uploadData(
        fullFileName,
        description,
        item.data,
        this.recordId,
        item.metadata
      );

      this.numSuccessfullyUploadedPhotos++;

      // Remove photo from this.allImagesData, so we won't upload it again in case of a failure
      this.deleteImageById(item.id);
    }
  }

  getFullFileName(item) {
    const ext = item.metadata.edited
      ? IMAGE_EXT
      : item.metadata.ext || IMAGE_EXT;
    let fullFileName;
    if (this.imagesName) {
      const prefix = String(this.imagesName).trim().replaceAll(" ", "_");
      fullFileName = `${prefix}_${item.id + 1}`;
    } else {
      fullFileName = item.editedImageInfo.fileName || item.metadata.fileName;
    }
    if (!isNullOrEmpty(ext)) {
      fullFileName += `.${ext}`;
    }

    // Replace whitespaces with underscores
    fullFileName = fullFileName.replaceAll(" ", "_");

    return fullFileName;
  }

  // Use LDS createContentDocumentAndVersion function to upload file to a ContentVersion object.
  // This method creates drafts for ContentDocument and ContentVersion objects.
  // https://developer.salesforce.com/docs/atlas.en-us.uiapi.meta/uiapi/ui_api_resources_create_content_document_and_version.htm
  async uploadData(fileName, description, fileData, recordId, metadata) {
    log(`Uploading '${fileName}'...`);
    let fileObject = dataURLtoFile(fileData, fileName);
    const contentDocumentAndVersion =
      await unstable_createContentDocumentAndVersion({
        title: fileName,
        description: description,
        fileData: fileObject
      });

    await this.stampContentVersion(contentDocumentAndVersion, metadata);

    const contentDocumentId = contentDocumentAndVersion.contentDocument.id;

    // Create a ContentDocumentLink (CDL) to associate the uploaded file
    // to the Files related list of the record.
    await this.createCdl(recordId, contentDocumentId);
    if (this.otherRecordId) {
      await this.createCdl(this.otherRecordId, contentDocumentId);
    }

    this.dispatchEvent(
      new CustomEvent("createdcontentdocument", {
        detail: contentDocumentId
      })
    );
  }

  /**
   * Stamp capture time and GPS on ContentVersion (Image_DateTime__c, Image_Geolocation__c).
   * Best effort: a failure here never fails the upload. Set skip-capture-metadata when the
   * org does not have these fields.
   * Geolocation constituents use *Latitude__s / *Longitude__s.
   * https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/compound_fields_geolocation.htm
   * https://developer.salesforce.com/docs/atlas.en-us.uiapi.meta/uiapi/ui_api_resources_records_update.htm
   */
  async stampContentVersion(contentDocumentAndVersion, metadata) {
    const contentVersionId =
      contentDocumentAndVersion?.contentVersion?.id ||
      contentDocumentAndVersion?.contentVersion?.Id;
    if (this.skipCaptureMetadata || !contentVersionId || !metadata) {
      return;
    }
    const fields = { Id: contentVersionId };
    if (metadata.capturedAt) {
      fields.Image_DateTime__c = metadata.capturedAt;
    }
    if (
      Number.isFinite(metadata.latitude) &&
      Number.isFinite(metadata.longitude)
    ) {
      fields.Image_Geolocation__Latitude__s = metadata.latitude;
      fields.Image_Geolocation__Longitude__s = metadata.longitude;
    }
    if (Object.keys(fields).length === 1) {
      return;
    }
    try {
      await updateRecord({ fields });
    } catch (e) {
      // Fields missing or not writable in this org: keep the file, drop the metadata.
      log(`Capture metadata not saved: ${JSON.stringify(e)}`);
    }
  }

  async createCdl(recordId, contentDocumentId) {
    debug("Creating a CDL...");

    await createRecord({
      apiName: "ContentDocumentLink",
      fields: {
        LinkedEntityId: recordId,
        ContentDocumentId: contentDocumentId,
        ShareType: "V"
      }
    })
      .then(() => {
        debug("Successfully created a CDL!");
      })
      .catch((e) => {
        log(`Failed to create a CDL: ${JSON.stringify(e)}`);
        throw e;
      });
  }
}