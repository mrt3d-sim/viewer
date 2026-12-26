import type { components } from './schema';

export type Schemas = components['schemas'];

export type Snapshot = Schemas['Snapshot'];
export type Delta = Schemas['Delta'];
export type Alert = Schemas['Alert'];
export type AlertKey = Schemas['AlertKey'];
export type Severity = Schemas['Severity'];
export type Train = Schemas['Train'];
export type TrainId = Schemas['TrainId'];
export type Track = Schemas['Track'];
export type TrainState = Schemas['TrainState'];
export type Platform = Schemas['Platform'];
export type CrowdLevel = Schemas['CrowdLevel'];
export type FacilityState = Schemas['FacilityState'];
export type FacilityId = Schemas['FacilityId'];
export type FacilityType = Schemas['FacilityType'];
export type Incident = Schemas['Incident'];
export type IncidentType = Schemas['IncidentType'];
export type IncidentSpec = Schemas['IncidentSpec'];
export type Departure = Schemas['Departure'];
export type History = Schemas['History'];
export type Clock = Schemas['Clock'];
export type DayType = Schemas['DayType'];
export type ControlResult = Schemas['ControlResult'];
export type ErrorBody = Schemas['ErrorBody'];
export type ReasonKey = Schemas['ReasonKey'];
export type Timetable = Schemas['Timetable'];

export type StreamMessage = Snapshot | Delta;
