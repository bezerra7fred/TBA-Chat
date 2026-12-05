// The signup page used to load customer testimonials from Chatwoot's CDN. TBA
// Chat has no testimonial feed, so nothing is requested and the panel stays
// empty.
export const getTestimonialContent = () => Promise.resolve({ data: [] });
