/**
 * De bouwstenen van de uitleendienst (zie docs/design-decisions.md, "Eén kit
 * voor elk scherm"). Geen van deze bestanden heeft `'use client'`, dus een
 * servercomponent kan er net zo goed uit importeren; enkel een onderdeel met een
 * callback (`SegButtons`, `QuantityStepper`, `IconButton` met `onClick`) hoort
 * in een clientcomponent. `InfoTip` komt uit `@vtk/ui/info-tip`.
 */
export * from './actions';
export * from './archive';
export * from './content';
export * from './fields';
export * from './filters';
export * from './head';
export * from './marks';
export * from './rows';
