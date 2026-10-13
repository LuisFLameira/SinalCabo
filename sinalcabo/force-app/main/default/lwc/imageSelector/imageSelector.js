import { LightningElement, api } from "lwc";
import LightningConfirm from "lightning/confirm";
import { debug } from "c/utilsImageCapture";
import { processImage } from 'lightning/mediaUtils';

export default class ImageSelector extends LightningElement {
  @api
  allImagesData;

  /** Camera-only capture (HTML capture=environment). Defaults off for Add Photo. */
  @api
  useCameraOnly = false;

  /** Hide Add to Record when the parent uploads itself. Defaults off. */
  @api
  hideUploadButton = false;

  previewImage = null;
  maxHeightForPreview;
  pageWidth;

  get totalSelectedImages() {
    return this.allImagesData.length;
  }

  get noImagesSelected() {
    return this.totalSelectedImages === 0 && !this.isPreviewingImage;
  }

  get someImagesSelected() {
    return this.totalSelectedImages > 0 && !this.isPreviewingImage;
  }

  get isPreviewingImage() {
    return this.previewImage !== null;
  }

  get imageText() {
    return this.totalSelectedImages > 1 ? "images" : "image";
  }

  get emptyStateTitle() {
    return this.useCameraOnly ? "Take Photo" : "Add an image to this record";
  }

  get showUploadButton() {
    return !this.hideUploadButton;
  }

  renderedCallback() {
    // LWC HTML rejects capture on <input>; set it so mobile opens the camera.
    // https://developer.salesforce.com/docs/platform/lwc/guide/create-components-html.html
    if (this.useCameraOnly) {
      const input = this.template.querySelector('[data-id="camera-input"]');
      if (input && input.getAttribute("capture") !== "environment") {
        input.setAttribute("capture", "environment");
      }
    }
    if (
      this._needsUploadScroll &&
      this.someImagesSelected &&
      this.showUploadButton
    ) {
      this._needsUploadScroll = false;
      const footer = this.template.querySelector('[data-id="upload-footer"]');
      footer?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  handleTakePhoto() {
    const input = this.template.querySelector('[data-id="camera-input"]');
    input?.click();
  }

  get previewContainer() {
    return this.template.querySelector('[data-id="preview-container"]');
  }

  get imageInfoViewer() {
    return this.template.querySelector('[data-id="image-info-viewer"]');
  }

  dispatchPreviewOpen(open) {
    this.dispatchEvent(
      new CustomEvent("previewopen", {
        bubbles: true,
        composed: true,
        detail: { open: !!open }
      })
    );
  }

  disconnectedCallback() {
    if (this.isPreviewingImage) {
      this.dispatchPreviewOpen(false);
    }
  }

  handleImageSelectedForPreview(event) {
    const selectedId = parseInt(event.currentTarget.dataset.id, 10);
    for (const item of this.allImagesData) {
      if (item.id === selectedId) {
        this.previewImage = item;
        break;
      }
    }

    this.pageWidth = window.visualViewport?.width || window.innerWidth;
    this.maxHeightForPreview =
      window.visualViewport?.height || window.innerHeight;
    this.dispatchPreviewOpen(true);
  }

  handlePreviewScreenRendered() {
    const header = this.template.querySelector('[data-id="preview-header"]');
    const footer = this.template.querySelector('[data-id="preview-footer"]');
    const viewportHeight =
      window.visualViewport?.height || window.innerHeight;
    this.maxHeightForPreview =
      viewportHeight -
      (header?.offsetHeight || 0) -
      (footer?.offsetHeight || 0);
    debug("Preview container max height = " + this.maxHeightForPreview);
    if (this.previewContainer) {
      this.previewContainer.style.maxHeight = this.maxHeightForPreview + "px";
    }
    if (this.imageInfoViewer && this.previewContainer) {
      this.imageInfoViewer.style.maxWidth =
        this.previewContainer.offsetWidth + "px";
    }
  }

  backToPreviewAllImages(event) {
    event.preventDefault();
    this.previewImage = null;
    this.dispatchPreviewOpen(false);
  }

  async handleRemoveClicked(event) {
    event.preventDefault();
    const result = await LightningConfirm.open({
      message: "Removing the image deletes it from your uploaded images.",
      variant: "header",
      label: "Remove image?",
      theme: "error"
    });

    if (result === true) {
      this.dispatchEvent(
        new CustomEvent("delete", {
          detail: this.previewImage.id
        })
      );

      this.previewImage = null;
      this.dispatchPreviewOpen(false);
    }
  }

  handleImageSelectedForAnnotation() {
    const selectedId = this.previewImage.id;
    this.dispatchEvent(
      new CustomEvent("annotateimage", {
        detail: selectedId
      })
    );
  }

  async handleFilesSelected(event) {
    const files = event.target.files;
    this._needsUploadScroll = true;
    this.dispatchEvent(
      new CustomEvent("selectimages", {
        detail: files
      })
    );
    event.target.value = "";
  }

  async handleUploadClicked() {
    const result = await LightningConfirm.open({
      message: "After uploading the images you can't edit them.",
      variant: "header",
      label: "Add images to record?",
      theme: "success"
    });

    if (result) {
      this.dispatchEvent(new CustomEvent("uploadrequest"));
    }
  }
}