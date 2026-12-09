package cl.iberfit.m26.phone

import org.junit.Assert.*
import org.junit.Test

class SessionPdfExportLeaseTest {
    private val pdf = "%PDF-1.4\n" + "x".repeat(100) + "\n%%EOF\n"

    @Test fun acceptsOnlyBoundedAsciiPdfAndSingleOutstandingPicker() {
        val lease = SessionPdfExportLease()
        for (invalid in listOf("https://example.com", pdf + "x", pdf.replace("x", "ñ"),
            pdf.replace("x", "\u0000"), "%PDF-1.4\n" + "x".repeat(SessionPdfExportLease.MAX_BYTES) + "\n%%EOF\n")) {
            assertFalse(lease.begin(invalid, 100))
        }
        assertTrue(lease.begin(pdf, 100))
        assertFalse(lease.begin(pdf, 101))
        assertArrayEquals(pdf.toByteArray(Charsets.US_ASCII), lease.finish(102))
        assertNull(lease.finish(103))
        assertTrue(lease.begin(pdf, 104))
    }

    @Test fun retiredPickerCannotReleaseNewerExport() {
        val lease = SessionPdfExportLease()
        assertTrue(lease.begin(pdf, 100))
        lease.retire()
        assertTrue(lease.pickerOutstanding)
        assertFalse(lease.begin(pdf, 101))
        assertNull(lease.finish(102))
        assertTrue(lease.begin(pdf, 103))
        assertArrayEquals(pdf.toByteArray(Charsets.US_ASCII), lease.finish(104))
    }

    @Test fun recreatedActivityCannotAssignOldPickerResultToNewDocument() {
        val lease = SessionPdfExportLease()
        lease.restoreOutstandingPicker()
        assertFalse(lease.begin(pdf, 100))
        assertNull(lease.finish(101))
        assertTrue(lease.begin(pdf, 102))
        assertArrayEquals(pdf.toByteArray(Charsets.US_ASCII), lease.finish(103))
    }

    @Test fun expiresAndRejectsClockRegression() {
        val lease = SessionPdfExportLease()
        assertTrue(lease.begin(pdf, 100))
        lease.expire(100 + SessionPdfExportLease.TTL_MS)
        assertFalse(lease.begin(pdf, 101 + SessionPdfExportLease.TTL_MS))
        assertNull(lease.finish(102 + SessionPdfExportLease.TTL_MS))
        assertTrue(lease.begin(pdf, 500))
        assertNull(lease.finish(499))
        assertTrue(lease.begin(pdf, 500))
        assertNotNull(lease.finish(500 + SessionPdfExportLease.TTL_MS - 1))
    }
}
