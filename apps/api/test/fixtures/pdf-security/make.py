"""Makes the encrypted sample PDFs of knowledge-copy-protected.test.ts (ADR 0534), with real tools.

  py make.py <this folder>             pypdf: RC4-40 (R2), RC4-128 (R3)
  gswin64c -dNOPAUSE -dBATCH -sDEVICE=pdfwrite -sOwnerPassword=owner-secret -dEncryptionR=3 -dKeyLength=128
    -dPermissions=-3904 -sOutputFile=gs-r3.pdf plain.pdf   Ghostscript 10.04: R3 with object streams

Each sample has one page whose content stream says "Hallo Kopierschutz"; js-r3.pdf also names /JavaScript in
it, inside the encrypted stream, where the platform (which decrypts nothing) can't see it.
"""
import sys
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject

out = sys.argv[1]
TEXT = b"BT /F1 12 Tf 20 100 Td (Hallo Kopierschutz) Tj ET"


def sample(data: bytes) -> PdfWriter:
    w = PdfWriter()
    page = w.add_blank_page(200, 200)
    s = DecodedStreamObject()
    s.set_data(data)
    page[NameObject("/Contents")] = w._add_object(s)
    return w


def write(name: str, data: bytes, algorithm: str | None, user: str = "") -> None:
    w = sample(data)
    if algorithm:
        # Copying and changing not allowed: a copy-protected PDF (permissions only).
        w.encrypt(user_password=user, owner_password="owner-secret", algorithm=algorithm, permissions_flag=-3904)
    with open(f"{out}/{name}", "wb") as f:
        w.write(f)


write("plain.pdf", TEXT, None)
write("r2.pdf", TEXT, "RC4-40")
write("r3.pdf", TEXT, "RC4-128")
write("js-r3.pdf", b"% /JavaScript\n" + TEXT, "RC4-128")
write("password-r3.pdf", TEXT, "RC4-128", user="open-sesame")
