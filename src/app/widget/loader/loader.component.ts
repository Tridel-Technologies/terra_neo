import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-loader',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './loader.component.html',
  styleUrls: ['./loader.component.css'],
})
export class LoaderComponent {
  @Input() message: string = 'Loading Oceanographic Data...';
  @Input() subMessage: string = 'Processing acoustic ensembles & profile bins...';
  @Input() show: boolean = true;
}

