"""Masked local entry and Windows Credential Manager storage for the UAT token."""

import ctypes
from ctypes import wintypes


TARGET = "JusLink/4PL/UAT/TransportPlanCLI"
GENERIC = 1
PERSIST_LOCAL_MACHINE = 2
ERROR_NOT_FOUND = 1168
MAX_BLOB_BYTES = 2560


class Credential(ctypes.Structure):
    _fields_ = [
        ("Flags", wintypes.DWORD),
        ("Type", wintypes.DWORD),
        ("TargetName", wintypes.LPWSTR),
        ("Comment", wintypes.LPWSTR),
        ("LastWritten", wintypes.FILETIME),
        ("CredentialBlobSize", wintypes.DWORD),
        ("CredentialBlob", ctypes.POINTER(ctypes.c_ubyte)),
        ("Persist", wintypes.DWORD),
        ("AttributeCount", wintypes.DWORD),
        ("Attributes", ctypes.c_void_p),
        ("TargetAlias", wintypes.LPWSTR),
        ("UserName", wintypes.LPWSTR),
    ]


CredentialPointer = ctypes.POINTER(Credential)


def read():
    api = ctypes.WinDLL("Advapi32.dll", use_last_error=True)
    api.CredReadW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.POINTER(CredentialPointer)]
    api.CredReadW.restype = wintypes.BOOL
    api.CredFree.argtypes = [ctypes.c_void_p]
    api.CredFree.restype = None
    credential = CredentialPointer()
    if not api.CredReadW(TARGET, GENERIC, 0, ctypes.byref(credential)):
        error = ctypes.get_last_error()
        if error == ERROR_NOT_FOUND:
            return None
        raise ctypes.WinError(error)
    try:
        entry = credential.contents
        return ctypes.string_at(entry.CredentialBlob, entry.CredentialBlobSize).decode("ascii")
    finally:
        api.CredFree(credential)


def save(token):
    data = token.encode("ascii")
    if len(data) > MAX_BLOB_BYTES:
        raise ValueError("Token exceeds the Windows credential size limit.")
    blob = (ctypes.c_ubyte * len(data)).from_buffer_copy(data)
    credential = Credential(
        Type=GENERIC,
        TargetName=TARGET,
        CredentialBlobSize=len(blob),
        CredentialBlob=blob,
        Persist=PERSIST_LOCAL_MACHINE,
        UserName="JusLink 4PL UAT",
    )
    api = ctypes.WinDLL("Advapi32.dll", use_last_error=True)
    api.CredWriteW.argtypes = [CredentialPointer, wintypes.DWORD]
    api.CredWriteW.restype = wintypes.BOOL
    try:
        if not api.CredWriteW(ctypes.byref(credential), 0):
            raise ctypes.WinError(ctypes.get_last_error())
    finally:
        ctypes.memset(blob, 0, len(blob))


def prompt():
    import tkinter
    from tkinter import simpledialog

    try:
        parent = tkinter.Tk()
        try:
            parent.withdraw()
            parent.attributes("-topmost", True)
            return simpledialog.askstring(
                "4PL UAT 运输计划授权",
                "请粘贴 4PL UAT 令牌（不含 Bearer 前缀）：",
                show="*",
                parent=parent,
            )
        finally:
            parent.destroy()
    except tkinter.TclError as error:
        raise RuntimeError("Windows desktop dialog unavailable.") from error
