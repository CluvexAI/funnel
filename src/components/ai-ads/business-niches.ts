/** Wide business-niche catalog for the AI Ads sign-up (Business Profile → Business Niche). */

export interface BusinessNicheGroup {
  category: string;
  niches: string[];
}

export const BUSINESS_NICHES: BusinessNicheGroup[] = [
  { category: "Automotive", niches: ["Auto Cleaning", "Auto Dealers", "Auto Repair / Maintenance", "Auto Wraps / Coating", "Boating Sales", "Car Rentals", "Car Wash & Detailing", "Driving Schools", "Motorcycle Dealers", "RV Dealers", "Tyres & Wheels", "Yacht Broker", "Yacht Charter", "Yacht Sales"] },
  { category: "Beauty & Spas", niches: ["Barbershops", "Body Sculpting", "Brows & Lashes", "Cosmetic Procedures", "Day Spa", "Fashion", "Hair Extensions", "Makeup Artists", "Massage", "Medical Spas", "Nail Salon", "Permanent Makeup", "Salons", "Skin Care / Facials", "Spas", "Tanning", "Tattoo", "Waxing & Threading"] },
  { category: "Building / Repairs", niches: ["Backyard / Landscaping Construction", "Basement Finishing", "Bathroom Remodel", "Concrete & Paving", "Custom Closets", "Custom Home Builder", "Decks & Patios", "Electrician", "Epoxy Flooring", "Exterior Screens", "Fencing Company", "Flooring", "Garage Doors", "General Contractors", "Gutter Cleaning", "Handyman Services", "Home Inspectors", "Home Remodeling", "Home Repairs", "Kitchen Remodel", "Painting", "Plumbing", "Pool Builders", "Roofing", "Solar", "Spray Foam Insulation", "Trades", "Windows & Doors"] },
  { category: "Home Services", niches: ["Air Conditioning / HVAC", "Appliance Repair", "Carpet / Upholstery Cleaning", "Carpet Cleaning", "Chimney Services", "Concrete Services", "Custom Closets", "Electrician", "Exterior Screens", "Fencing Company", "Flooring", "Garage Door Repair", "Gutter Cleaning", "Home Cleaning", "Home Inspectors", "Home Repairs", "House Cleaning", "HVAC", "HVAC Commercial", "HVAC Residential", "Interior Design", "Junk Removal", "Landscaping", "Locksmith", "Mattress Stores", "Moving Companies", "Pest Control", "Plumbers", "Pool Services", "Pressure Washing", "Restoration Services", "Security", "Security Systems", "Specialty Services", "Tiny Home Builder", "Tree Services", "Water Purifiers", "Window Cleaning", "Window Installations"] },
  { category: "Food & Drink", niches: ["Bakeries", "Banquet Hall", "Bars", "Breweries, Wineries & Distilleries", "Cafes & Treats", "Catering Services", "CBD Products", "Cloud Kitchens", "Coffee Shops", "Food Trucks", "Ice Cream & Desserts", "Juice & Smoothie Bars", "Meal Prep & Delivery", "Pizzeria", "Restaurants", "Wedding Venue"] },
  { category: "Health and Fitness", niches: ["Bootcamps", "Boxing", "Chiropractors", "CrossFit", "Dance Classes", "Fitness Classes", "Gyms", "Martial Arts", "Med Spa", "Nutritionists", "Personal Trainers", "Personal Training", "Physical Therapist", "Pilates", "Sports", "Swim Schools", "Weight Loss / GLP-1", "Yoga", "Yoga Studios"] },
  { category: "Medical / Dental", niches: ["Ayurveda / Alternative Medicine", "Cosmetic Surgery", "Dental Clinics", "Dermatology", "Diagnostic Labs", "Eye Care / Optometry", "Fertility Clinics", "Hair Transplant", "Hospitals & Clinics", "Mental Health / Therapy", "Orthodontics", "Pharmacies", "Physiotherapy", "Weight Loss Clinics"] },
  { category: "Real Estate", niches: ["Builders & Developers", "Commercial Real Estate", "Co-working Spaces", "Mortgage Brokers", "Property Management", "Real Estate Agents", "Rental Properties", "Self Storage"] },
  { category: "Professional Services", niches: ["Accounting & Tax", "Advertising Agency", "Architecture Firms", "Business Coaching", "Consulting", "Insurance Agents", "Financial Advisors", "Immigration Services", "IT Services", "Legal Services", "Notary / Documentation", "Printing & Signage", "Recruitment / Staffing", "Translation Services", "Branding Agency", "Creative / Design Agency", "Digital Marketing Agency", "Hospice Agency", "Marketing Agency", "PR / Public Relations Agency", "SaaS Agency", "SEO Agency", "Social Media Agency", "Staffing Agency", "Web Design Agency"] },
  { category: "Education / Training", niches: ["Coaching Centers", "Colleges & Universities", "Daycare / Preschool", "Language Schools", "Music Classes", "Online Courses", "Skill Training", "Study Abroad Consultants", "Tutoring", "Vocational Training"] },
  { category: "Retail / E-commerce", niches: ["Bookstores", "Clothing & Fashion", "Electronics", "Florists", "Furniture Stores", "Gift Shops", "Grocery & Supermarkets", "Jewellery", "Online Store (Shopify / WooCommerce)", "Mobile Phone Stores", "Sporting Goods", "Toys & Kids"] },
  { category: "Events / Weddings", niches: ["Decor & Rentals", "DJs & Entertainment", "Event Venues", "Photographers", "Videographers", "Wedding Planners"] },
  { category: "Travel / Hospitality", niches: ["Bed & Breakfast", "Homestays", "Hotels & Resorts", "Tour Operators", "Travel Agencies", "Visa Services"] },
  { category: "Pets / Animals", niches: ["Dog Training", "Pet Boarding", "Pet Grooming", "Pet Stores", "Veterinary Clinics"] },
  { category: "Technology / Software", niches: ["App Development", "Cybersecurity", "Digital Marketing", "SaaS", "Web Design & Development"] },
  { category: "Finance / Insurance", niches: ["Banks & Credit Unions", "Crypto / Fintech", "Loans & Credit", "Investment Services", "Tax Filing"] },
  { category: "Manufacturing / Industrial", niches: ["Industrial Equipment", "Packaging", "Printing", "Textiles & Garments", "Wholesale / Distribution"] },
  { category: "Agriculture", niches: ["Farm Equipment", "Fertilizers & Seeds", "Nurseries & Plants", "Organic Produce"] },
  { category: "Nonprofit / Community", niches: ["Charities", "Churches & Religious Organizations", "Community Groups", "Political / Campaigns"] },
  { category: "Entertainment / Media", niches: ["Gaming & Esports", "Music Production", "Photography Studios", "Podcasts", "Theatres & Cinemas", "Video Production"] },
  { category: "Legal Services", niches: ["Bankruptcy Lawyer", "Criminal Defense Lawyer", "DUI Lawyer", "Estate Planning", "Family Law / Divorce", "Immigration Lawyer", "Personal Injury Lawyer", "Tax Attorney", "Workers' Compensation Lawyer"] },
  { category: "Senior & Family Care", niches: ["Assisted Living", "Funeral Services", "Home Health Care", "Child Care", "Senior Care / Home Care", "Adoption Services"] },
  { category: "Photography & Creative", niches: ["Event Photography", "Family Portraits", "Graphic Design", "Videography", "Wedding Photography"] },
  { category: "Other", niches: ["Other / Not listed"] },
];
