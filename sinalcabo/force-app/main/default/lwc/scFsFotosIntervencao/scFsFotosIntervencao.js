import { LightningElement, api } from "lwc";
import { CloseActionScreenEvent } from "lightning/actions";

const CLOSE_DELAY_MS = 1500;

/**
 * "Fotos da Intervenção" Screen Action (Image Capture Kit entry point). Works on any object that supports Files:
 * photos are uploaded by c-image-capture and linked to the current record.
 * @see https://developer.salesforce.com/docs/platform/lwc/guide/use-quick-actions-screen.html
 */
export default class ScFsFotosIntervencao extends LightningElement {
	/** Record the photos are attached to. Set by the Quick Action or by a parent. */
	@api recordId;

	/** API name of the record's object. Set by the Quick Action. */
	@api objectApiName;

	/** Optional title prefix for uploaded files, e.g. "Site Visit". */
	@api imagesName;

	/** Skip writing Image_DateTime__c / Image_Geolocation__c on ContentVersion. */
	@api skipCaptureMetadata = false;

	_photoBusy = false;

	get containerClass() {
		return this._photoBusy ? "container container_busy" : "container";
	}

	handlePhotoBusy(event) {
		// imageCapture sets busy only for Crop/Draw/preview, not file read.
		this._photoBusy = !!event.detail?.busy;
	}

	handleImagesUploaded(event) {
		// Let the host react (e.g. refresh a related list) before closing.
		this.dispatchEvent(
			new CustomEvent("imagesuploaded", { detail: { count: event?.detail?.count ?? 0 } })
		);
		// CloseActionScreenEvent closes a Quick Action; closeaction lets a
		// custom modal host close itself when this component is embedded.
		// eslint-disable-next-line @lwc/lwc/no-async-operation
		setTimeout(() => {
			this.dispatchEvent(new CloseActionScreenEvent());
			this.dispatchEvent(new CustomEvent("closeaction", { bubbles: true, composed: true }));
		}, CLOSE_DELAY_MS);
	}
}