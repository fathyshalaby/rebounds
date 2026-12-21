/**
 * Marks AI-written text so software can tell it apart (EU AI Act, Article 50(2)). The term is
 * the one the IPTC publishes for the origin of digital content, so other tools can read it.
 * Rebound's own fixed wording (the suggested offer inside your product) isn't AI-written.
 */
export const AI_WRITTEN = "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia";

/** What goes with an AI-written plan to Stripe, as metadata on the product. */
export const AI_METADATA = { ai_generated: "true", digital_source_type: AI_WRITTEN };
