import { ABAPKIT_DDIC_HELPER_VERSION } from "../config.js";

export const HELPER_NAMES = {
  transport: "ZCL_AK_CREATE_TRANSPORT",
  domain: "ZCL_AK_CREATE_DOMAIN",
  dataElement: "ZCL_AK_CREATE_DATA_ELEMENT",
  structure: "ZCL_AK_CREATE_STRUCTURE",
  tableType: "ZCL_AK_CREATE_TABLE_TYPE",
  dbTable: "ZCL_AK_CREATE_DB_TABLE",
} as const;

export function buildEphemeralRunnerName(tag: string, suffix?: string): string {
  const cleanTag = tag.toUpperCase().replace(/[^A-Z0-9_]/g, "");
  const cleanSuffix = (suffix ?? Date.now().toString(36).slice(-6)).toUpperCase().replace(/[^A-Z0-9_]/g, "");
  return `ZCL_AK_RT_${cleanTag}_${cleanSuffix}`.substring(0, 30);
}

export function buildClassRunSource(className: string, bodyLines: string): string {
  const name = className.toUpperCase();
  return [
    `CLASS ${name} DEFINITION PUBLIC FINAL CREATE PUBLIC.`,
    `  PUBLIC SECTION.`,
    `    INTERFACES if_oo_adt_classrun.`,
    `ENDCLASS.`,
    ``,
    `CLASS ${name} IMPLEMENTATION.`,
    `  METHOD if_oo_adt_classrun~main.`,
    `    TRY.`,
    bodyLines,
    `        out->write( |ABAPKIT_OK| ).`,
    `      CATCH cx_root INTO DATA(lo_exc).`,
    `        DATA(lv_ak_cls) = cl_abap_typedescr=>describe_by_object_ref( lo_exc )->get_relative_name( ).`,
    `        out->write( |ABAPKIT_EXCEPTION_CLASS { lv_ak_cls }| ).`,
    `        out->write( |ABAPKIT_EXCEPTION_TEXT { lo_exc->get_text( ) }| ).`,
    `        IF lo_exc->previous IS BOUND.`,
    `          out->write( |ABAPKIT_EXCEPTION_PREVIOUS { lo_exc->previous->get_text( ) }| ).`,
    `        ENDIF.`,
    `        out->write( |ABAPKIT_ERR { lo_exc->get_text( ) }| ).`,
    `    ENDTRY.`,
    `  ENDMETHOD.`,
    `ENDCLASS.`,
  ].join("\n");
}

export function buildHelperStubSource(helperName: string, description: string): string {
  const name = helperName.toUpperCase();
  return [
    `CLASS ${name} DEFINITION PUBLIC FINAL CREATE PUBLIC.`,
    `  PUBLIC SECTION.`,
    `    CONSTANTS gc_version TYPE string VALUE '${ABAPKIT_DDIC_HELPER_VERSION}'.`,
    `    CLASS-METHODS get_description RETURNING VALUE(rv_desc) TYPE string.`,
    `ENDCLASS.`,
    ``,
    `CLASS ${name} IMPLEMENTATION.`,
    `  METHOD get_description.`,
    `    rv_desc = '${description.replace(/'/g, "''")}'.`,
    `  ENDMETHOD.`,
    `ENDCLASS.`,
  ].join("\n");
}

export interface ParsedRunnerOutput {
  ok: boolean;
  error?: string;
  exceptionClass?: string;
  exceptionText?: string;
  exceptionPrevious?: string;
  request?: string;
  task?: string;
  raw: string;
}

export function parseRunnerOutput(raw: string): ParsedRunnerOutput {
  const errMatch = raw.match(/ABAPKIT_ERR\s+(.*)/);
  const clsMatch = raw.match(/ABAPKIT_EXCEPTION_CLASS\s+(\S+)/);
  const txtMatch = raw.match(/ABAPKIT_EXCEPTION_TEXT\s+(.+?)(?=\r?\n|$)/);
  const prevMatch = raw.match(/ABAPKIT_EXCEPTION_PREVIOUS\s+(.+?)(?=\r?\n|$)/);
  const trMatch = raw.match(/ABAPKIT_OK\s+request=([A-Z0-9]+)\s+task=([A-Z0-9]+)/);
  const ok = /ABAPKIT_OK/.test(raw) && !errMatch;

  return {
    ok,
    error: errMatch?.[1]?.trim(),
    exceptionClass: clsMatch?.[1]?.trim(),
    exceptionText: txtMatch?.[1]?.trim(),
    exceptionPrevious: prevMatch?.[1]?.trim(),
    request: trMatch?.[1],
    task: trMatch?.[2],
    raw,
  };
}
