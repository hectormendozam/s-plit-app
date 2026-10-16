package com.split;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class OrderStateTest {
    @Test void enforcesOperationalSequence() {
        assertTrue(Store.canTransition("SENT_TO_BAR","PREPARING"));
        assertTrue(Store.canTransition("PREPARING","READY"));
        assertTrue(Store.canTransition("READY","COMPLETED"));
        assertFalse(Store.canTransition("PAYMENT_PENDING","PREPARING"));
        assertFalse(Store.canTransition("SENT_TO_BAR","COMPLETED"));
        assertFalse(Store.canTransition("COMPLETED","READY"));
        assertFalse(Store.canTransition("CANCELLED","PREPARING"));
    }
}
