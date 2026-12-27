package dev.omalauncher.nova

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test

class NovaEventTest {
    @Test fun readsTheStream() {
        assertEquals(NovaEvent.Delta("при"), NovaEvent.parse("""{"delta":"при"}"""))
        assertEquals(NovaEvent.Done, NovaEvent.parse("""{"done":true,"tokens":12}"""))
        assertEquals(NovaEvent.Failed("ядро недоступно"), NovaEvent.parse("""{"ok":false,"error":"ядро недоступно"}"""))
    }

    @Test fun skipsWhatItDoesNotKnow() {
        assertNull(NovaEvent.parse(""))
        assertNull(NovaEvent.parse("not json"))
        assertNull(NovaEvent.parse("""{"tool":"web"}"""))
    }

    @Test fun readsTheStatus() {
        val status = NovaStatus.parse("""{"up":2,"total":5,"model":{"id":"main","remote":"deepseek-v4.1-flash"},"services":[]}""")
        assertEquals(NovaStatus(2, 5, "deepseek-v4.1-flash"), status)
        assertTrue(status.running)
        assertFalse(NovaStatus.parse("""{"up":0,"total":5,"model":null}""").running)
    }
}
