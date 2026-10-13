import { LightningElement } from "lwc";
import { Colors } from "c/utilsImageCapture";

export default class ColorsPicker extends LightningElement {
  selectedColor = Colors.Red;

  connectedCallback() {
    this.notifyColorChanged();
  }

  notifyColorChanged() {
    this.dispatchEvent(
      new CustomEvent("colorchanged", {
        detail: this.selectedColor
      })
    );
  }

  get isRedSelected() {
    return this.selectedColor === Colors.Red;
  }

  selectColorRed(event) {
    event.preventDefault();
    this.selectedColor = Colors.Red;
    this.notifyColorChanged();
  }

  get isGreenSelected() {
    return this.selectedColor === Colors.Green;
  }

  selectColorGreen(event) {
    event.preventDefault();
    this.selectedColor = Colors.Green;
    this.notifyColorChanged();
  }

  get isWhiteSelected() {
    return this.selectedColor === Colors.White;
  }

  selectColorWhite(event) {
    event.preventDefault();
    this.selectedColor = Colors.White;
    this.notifyColorChanged();
  }

  get isBlackSelected() {
    return this.selectedColor === Colors.Black;
  }

  selectColorBlack(event) {
    event.preventDefault();
    this.selectedColor = Colors.Black;
    this.notifyColorChanged();
  }
}