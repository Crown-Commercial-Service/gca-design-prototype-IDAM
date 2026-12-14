const express = require('express')
const { findCompanyByNumber } = require('../services/companies-house')

const text = value => typeof value === 'string' ? value.trim() : ''
const selections = value => (value === undefined ? [] : Array.isArray(value) ? value : [value])
	.filter(item => item !== '_unchecked')
const isUKPostcode = value => /^(GIR0AA|[A-Z][A-HJ-Y]?\d[A-Z\d]?\d[ABD-HJLNP-UW-Z]{2})$/i.test(value.replace(/\s+/g, ''))
const isEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

const matchingOrganisations = [
	'Test AH', 'Tech8 LTD', 'Andy test', 'Test AH 2', 'Techno Ltd',
	'test 2', 'Test_1', 'AGT LTD', 'NK Test', 'test JA'
]

const registries = [
	'Charity Commission (England and Wales)', 'Scottish Charity Register',
	'Charity Commission for Northern Ireland', 'Mutuals Public Register',
	'Guernsey Registry', 'Jersey Financial Services Commission Registry',
	'Isle of Man Companies Registry', 'NHS Organisation Data Service',
	'UK Register of Learning Providers (UKPRN number)'
]

const buyerTypeLabels = {
	'central-government': 'Central government - UK or devolved administrations',
	'regional-local': 'Regional and local public authority (sub-central) - UK or devolved administrations',
	'public-undertaking': 'Public undertaking',
	'private-utility': 'Private utility',
	other: 'Other - only applies to non-contracting authorities establishing a dynamic market'
}

const supplierTypeLabels = {
	sme: 'Small or medium-sized enterprise (SME)',
	vcse: 'Voluntary, community and social enterprise (VCSE)',
	'supported-employment': 'Supported employment provider',
	'public-service-mutual': 'Public service mutual',
	none: 'None apply'
}

const journeyFields = [
	'v5OrgRole', 'v5HasCompaniesHouseNumber', 'v5CompaniesHouseNumber',
	'v5Registry', 'v5RegistryNumber', 'v5RegisteredCountry',
	'v5NonUkRegistry', 'v5NonUkRegistryNumber', 'v5IdentifierRoute', 'v5BackToName',
	'v5OrganisationName', 'v5MatchChoice', 'v5JoinOrganisation', 'v5JoinConfirm', 'v5JoinUnderstand',
	'v5OrganisationEmail', 'v5AddressLine1', 'v5AddressLine2', 'v5AddressTown', 'v5AddressPostcode',
	'v5IntAddressLine1', 'v5IntAddressTown', 'v5IntAddressPostcode', 'v5IntAddressCountry',
	'v5AddressRoute', 'v5SupplierTypes', 'v5BuyerType', 'v5DevolvedRegulations', 'v5DevolvedNations'
]

const getAddressLines = data => {
	if (data.v5AddressRoute === 'non-uk') {
		return [
			data.v5IntAddressLine1, data.v5IntAddressTown,
			data.v5IntAddressPostcode, data.v5IntAddressCountry
		].filter(Boolean)
	}
	return [
		data.v5AddressLine1, data.v5AddressLine2, data.v5AddressTown,
		data.v5AddressPostcode, 'United Kingdom'
	].filter(Boolean)
}

module.exports = ({ getData, renderPage: renderV5Page }) => {
	const router = express.Router()
	const resetJourney = data => {
		for (const field of journeyFields) delete data[field]
	}
	const renderPage = (req, res, view, pageId, additionalData = {}) =>
		renderV5Page(req, res, view, pageId, { matchingOrganisations, registries, ...additionalData })
	const renderValidationErrors = (req, res, view, pageId, messages, inputIds = {}) => {
		const errors = {}
		const errorList = []
		for (const [field, message] of Object.entries(messages)) {
			errors[field] = { text: message }
			errorList.push({ text: message, href: `#${inputIds[field] || field}` })
		}
		return renderPage(req, res, view, pageId, { errors, errorList })
	}

	// Organisation registration journey
	router.get('/v5/registration/organisation-type', (req, res) => renderPage(req, res, 'v5/registration/organisation-type', 'organisation-type'))
	router.post('/v5/registration/organisation-type', (req, res) => {
		const data = getData(req)
		const role = (req.body || {}).v5OrgRole
		if (!['buyer', 'supplier'].includes(role)) {
			delete data.v5OrgRole
			return renderValidationErrors(req, res, 'v5/registration/organisation-type', 'organisation-type',
				{ v5OrgRole: 'Select what you want to register your organisation as' })
		}
		resetJourney(data)
		data.v5OrgRole = role
		res.redirect('/v5/registration/companies-house-number')
	})

	router.get('/v5/registration/companies-house-number', (req, res) => renderPage(req, res, 'v5/registration/companies-house-number', 'companies-house-number'))
	router.post('/v5/registration/companies-house-number', async (req, res) => {
		const data = getData(req)
		const answer = (req.body || {}).v5HasCompaniesHouseNumber
		const number = text((req.body || {}).v5CompaniesHouseNumber)
		if (!['yes', 'no'].includes(answer)) {
			return renderValidationErrors(req, res, 'v5/registration/companies-house-number', 'companies-house-number',
				{ v5HasCompaniesHouseNumber: 'Select yes if your organisation has a Companies House number' })
		}
		if (answer === 'yes') {
			if (!number) {
				return renderValidationErrors(req, res, 'v5/registration/companies-house-number', 'companies-house-number',
					{ v5CompaniesHouseNumber: 'Enter your Companies House number' })
			}
			if (!/^[A-Z0-9]{8}$/i.test(number.replace(/\s+/g, ''))) {
				return renderValidationErrors(req, res, 'v5/registration/companies-house-number', 'companies-house-number',
					{ v5CompaniesHouseNumber: 'Enter a Companies House number in the correct format, like 12345678, SC123456 or SL12345A' })
			}
			data.v5HasCompaniesHouseNumber = answer
			data.v5CompaniesHouseNumber = number.replace(/\s+/g, '').toUpperCase()
			try {
				const company = await findCompanyByNumber(data.v5CompaniesHouseNumber)
				if (!company) {
					return renderValidationErrors(req, res, 'v5/registration/companies-house-number', 'companies-house-number',
						{ v5CompaniesHouseNumber: 'No company found with this Companies House number. Check the number and try again' })
				}
				const address = company.address || {}
				data.v5OrganisationName = company.name
				data.v5AddressLine1 = [
					text(address.care_of) && `c/o ${text(address.care_of)}`,
					text(address.po_box) && `PO Box ${text(address.po_box)}`,
					text(address.address_line_1)
				].filter(Boolean).join(', ')
				data.v5AddressLine2 = text(address.address_line_2)
				data.v5AddressTown = text(address.locality || address.region)
				data.v5AddressPostcode = text(address.postal_code)
			} catch (error) {
				console.error('Companies House lookup failed:', error.code || error.message)
				const message = error.code === 'COMPANIES_HOUSE_HTTP_429'
					? 'The Companies House service is busy. Try again later.'
					: 'We could not retrieve company details just now. Try again later.'
				return renderPage(req, res, 'v5/registration/companies-house-number', 'companies-house-number', {
					serviceError: message
				})
			}
			data.v5IdentifierRoute = 'companies-house'
			data.v5BackToName = '/v5/registration/companies-house-number'
			delete data.v5Registry
			delete data.v5RegistryNumber
			return res.redirect('/v5/registration/organisation-name')
		}
		data.v5HasCompaniesHouseNumber = answer
		delete data.v5CompaniesHouseNumber
		res.redirect('/v5/registration/registries')
	})

	router.get('/v5/registration/registries', (req, res) => renderPage(req, res, 'v5/registration/registries', 'registries'))
	router.post('/v5/registration/registries', (req, res) => {
		const data = getData(req)
		const registry = (req.body || {}).v5Registry
		const numbers = (req.body || {}).v5RegistryNumber
		const index = registries.indexOf(registry)
		const number = text(Array.isArray(numbers) ? numbers[index] : numbers)
		data.v5Registry = registry
		data.v5RegistryNumber = registry === 'none' ? '' : number
		if (!registry) {
			return renderValidationErrors(req, res, 'v5/registration/registries', 'registries',
				{ v5Registry: 'Select a registry, or select none apply' })
		}
		if (registry !== 'none' && !number) {
			return renderValidationErrors(req, res, 'v5/registration/registries', 'registries',
				{ v5RegistryNumber: 'Enter the registration number' }, { v5RegistryNumber: `v5RegistryNumber-${index + 1}` })
		}
		data.v5IdentifierRoute = registry === 'none' ? 'ppon' : 'registry'
		data.v5BackToName = '/v5/registration/registries'
		res.redirect('/v5/registration/organisation-name')
	})

	router.get('/v5/registration/where-registered', (req, res) => renderPage(req, res, 'v5/registration/where-registered', 'where-registered'))
	router.post('/v5/registration/where-registered', (req, res) => {
		const data = getData(req)
		const country = text((req.body || {}).v5RegisteredCountry)
		if (!country) {
			return renderValidationErrors(req, res, 'v5/registration/where-registered', 'where-registered',
				{ v5RegisteredCountry: 'Select where your organisation is registered' })
		}
		data.v5RegisteredCountry = country
		res.redirect('/v5/registration/organisation-registry')
	})

	router.get('/v5/registration/organisation-registry', (req, res) => renderPage(req, res, 'v5/registration/organisation-registry', 'organisation-registry'))
	router.post('/v5/registration/organisation-registry', (req, res) => {
		const data = getData(req)
		const registry = (req.body || {}).v5NonUkRegistry
		const number = text((req.body || {}).v5NonUkRegistryNumber)
		if (!registry) {
			return renderValidationErrors(req, res, 'v5/registration/organisation-registry', 'organisation-registry',
				{ v5NonUkRegistry: "Select your organisation's registry" })
		}
		if (!number) {
			return renderValidationErrors(req, res, 'v5/registration/organisation-registry', 'organisation-registry',
				{ v5NonUkRegistryNumber: 'Enter the registration number' })
		}
		data.v5IdentifierRoute = 'non-uk-registry'
		data.v5BackToName = '/v5/registration/organisation-registry'
		res.redirect('/v5/registration/organisation-name')
	})

	router.get('/v5/registration/organisation-name', (req, res) => renderPage(req, res, 'v5/registration/organisation-name', 'organisation-name'))
	router.post('/v5/registration/organisation-name', (req, res) => {
		const data = getData(req)
		data.v5OrganisationName = text((req.body || {}).v5OrganisationName)
		if (!data.v5OrganisationName) {
			return renderValidationErrors(req, res, 'v5/registration/organisation-name', 'organisation-name',
				{ v5OrganisationName: "Enter your organisation's name" })
		}
		res.redirect('/v5/registration/matches-found')
	})

	router.get('/v5/registration/matches-found', (req, res) => renderPage(req, res, 'v5/registration/matches-found', 'matches-found'))
	router.post('/v5/registration/matches-found', (req, res) => {
		const data = getData(req)
		const choice = (req.body || {}).v5MatchChoice
		if (!choice) {
			return renderValidationErrors(req, res, 'v5/registration/matches-found', 'matches-found',
				{ v5MatchChoice: 'Select the organisation you want to register, or an organisation to request to join' })
		}
		if (choice.startsWith('join:')) {
			data.v5JoinOrganisation = choice.slice(5)
			delete data.v5JoinConfirm
			delete data.v5JoinUnderstand
			return res.redirect('/v5/registration/join-request')
		}
		res.redirect('/v5/registration/organisation-email')
	})

	router.get('/v5/registration/join-request', (req, res) => {
		const data = getData(req)
		if (!data.v5JoinOrganisation) return res.redirect('/v5/registration/matches-found')
		renderPage(req, res, 'v5/registration/join-request', 'join-request')
	})
	router.post('/v5/registration/join-request', (req, res) => {
		const data = getData(req)
		const confirm = (req.body || {}).v5JoinConfirm
		const understand = selections((req.body || {}).v5JoinUnderstand).indexOf('yes') !== -1
		const errors = {}
		if (!['yes', 'no'].includes(confirm)) {
			errors.v5JoinConfirm = `Select yes if you want to send a request to join ${data.v5JoinOrganisation}`
		}
		if (confirm !== 'no' && !understand) {
			errors.v5JoinUnderstand = 'Confirm you understand your name and email address will be shared with this organisation'
		}
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'v5/registration/join-request', 'join-request', errors)
		}
		if (confirm === 'no') return res.redirect('/v5/registration/matches-found')
		if (!Array.isArray(data.v5Organisations)) data.v5Organisations = []
		data.v5Organisations.push({ name: data.v5JoinOrganisation, role: data.v5OrgRole || 'supplier', status: 'pending' })
		res.redirect('/v5/registration/join-request-sent')
	})

	router.get('/v5/registration/join-request-sent', (req, res) => renderPage(req, res, 'v5/registration/join-request-sent', 'join-request-sent'))

	router.get('/v5/registration/organisation-email', (req, res) => renderPage(req, res, 'v5/registration/organisation-email', 'organisation-email'))
	router.post('/v5/registration/organisation-email', (req, res) => {
		const data = getData(req)
		data.v5OrganisationEmail = text((req.body || {}).v5OrganisationEmail)
		if (!data.v5OrganisationEmail) {
			return renderValidationErrors(req, res, 'v5/registration/organisation-email', 'organisation-email',
				{ v5OrganisationEmail: "Enter your organisation's email address" })
		}
		if (!isEmail(data.v5OrganisationEmail)) {
			return renderValidationErrors(req, res, 'v5/registration/organisation-email', 'organisation-email',
				{ v5OrganisationEmail: 'Enter an email address in the correct format, like name@example.com' })
		}
		res.redirect('/v5/registration/organisation-address')
	})

	const redirectAfterAddress = (req, res) => {
		const data = getData(req)
		res.redirect(data.v5OrgRole === 'buyer' ? '/v5/registration/buyer-type' : '/v5/registration/supplier-type')
	}

	router.get('/v5/registration/organisation-address', (req, res) => renderPage(req, res, 'v5/registration/organisation-address', 'organisation-address'))
	router.post('/v5/registration/organisation-address', (req, res) => {
		const data = getData(req)
		data.v5AddressLine1 = text((req.body || {}).v5AddressLine1)
		data.v5AddressLine2 = text((req.body || {}).v5AddressLine2)
		data.v5AddressTown = text((req.body || {}).v5AddressTown)
		data.v5AddressPostcode = text((req.body || {}).v5AddressPostcode)
		const errors = {}
		if (!data.v5AddressLine1) errors.v5AddressLine1 = 'Enter address line 1, typically the building and street'
		if (!data.v5AddressTown) errors.v5AddressTown = 'Enter town or city'
		if (!data.v5AddressPostcode) {
			errors.v5AddressPostcode = 'Enter postcode'
		} else if (!isUKPostcode(data.v5AddressPostcode)) {
			errors.v5AddressPostcode = 'Enter a full UK postcode'
		}
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'v5/registration/organisation-address', 'organisation-address', errors)
		}
		data.v5AddressRoute = 'uk'
		redirectAfterAddress(req, res)
	})

	router.get('/v5/registration/organisation-address-non-uk', (req, res) => renderPage(req, res, 'v5/registration/organisation-address-non-uk', 'organisation-address-non-uk'))
	router.post('/v5/registration/organisation-address-non-uk', (req, res) => {
		const data = getData(req)
		data.v5IntAddressLine1 = text((req.body || {}).v5IntAddressLine1)
		data.v5IntAddressTown = text((req.body || {}).v5IntAddressTown)
		data.v5IntAddressPostcode = text((req.body || {}).v5IntAddressPostcode)
		data.v5IntAddressCountry = text((req.body || {}).v5IntAddressCountry)
		const errors = {}
		if (!data.v5IntAddressLine1) errors.v5IntAddressLine1 = 'Enter address line 1, typically the building and street'
		if (!data.v5IntAddressTown) errors.v5IntAddressTown = 'Enter town or city'
		if (!data.v5IntAddressCountry) errors.v5IntAddressCountry = 'Select country'
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'v5/registration/organisation-address-non-uk', 'organisation-address-non-uk', errors)
		}
		data.v5AddressRoute = 'non-uk'
		redirectAfterAddress(req, res)
	})

	router.get('/v5/registration/supplier-type', (req, res) => renderPage(req, res, 'v5/registration/supplier-type', 'supplier-type'))
	router.post('/v5/registration/supplier-type', (req, res) => {
		const data = getData(req)
		let chosen = selections((req.body || {}).v5SupplierTypes)
		if (chosen.includes('none')) chosen = ['none']
		data.v5SupplierTypes = chosen
		if (!chosen.length) {
			return renderValidationErrors(req, res, 'v5/registration/supplier-type', 'supplier-type',
				{ v5SupplierTypes: 'Select which best describes your organisation, or select none apply' })
		}
		res.redirect('/v5/registration/check-answers')
	})

	router.get('/v5/registration/buyer-type', (req, res) => renderPage(req, res, 'v5/registration/buyer-type', 'buyer-type'))
	router.post('/v5/registration/buyer-type', (req, res) => {
		const data = getData(req)
		const type = (req.body || {}).v5BuyerType
		if (!buyerTypeLabels[type]) {
			return renderValidationErrors(req, res, 'v5/registration/buyer-type', 'buyer-type',
				{ v5BuyerType: 'Select your buyer organisation type' })
		}
		data.v5BuyerType = type
		res.redirect('/v5/registration/devolved-regulations')
	})

	router.get('/v5/registration/devolved-regulations', (req, res) => renderPage(req, res, 'v5/registration/devolved-regulations', 'devolved-regulations'))
	router.post('/v5/registration/devolved-regulations', (req, res) => {
		const data = getData(req)
		const answer = (req.body || {}).v5DevolvedRegulations
		if (!['yes', 'no'].includes(answer)) {
			return renderValidationErrors(req, res, 'v5/registration/devolved-regulations', 'devolved-regulations',
				{ v5DevolvedRegulations: 'Select yes if devolved nation regulations apply to your organisation' })
		}
		data.v5DevolvedRegulations = answer
		if (answer === 'no') {
			delete data.v5DevolvedNations
			return res.redirect('/v5/registration/check-answers')
		}
		res.redirect('/v5/registration/devolved-nations')
	})

	router.get('/v5/registration/devolved-nations', (req, res) => renderPage(req, res, 'v5/registration/devolved-nations', 'devolved-nations'))
	router.post('/v5/registration/devolved-nations', (req, res) => {
		const data = getData(req)
		const chosen = selections((req.body || {}).v5DevolvedNations)
		data.v5DevolvedNations = chosen
		if (!chosen.length) {
			return renderValidationErrors(req, res, 'v5/registration/devolved-nations', 'devolved-nations',
				{ v5DevolvedNations: 'Select which devolved nation regulations apply' })
		}
		res.redirect('/v5/registration/check-answers')
	})

	router.get('/v5/registration/check-answers', (req, res) => {
		const data = getData(req)
		const checkAnswersBackUrl = data.v5OrgRole === 'buyer'
			? (data.v5DevolvedRegulations === 'yes' ? '/v5/registration/devolved-nations' : '/v5/registration/devolved-regulations')
			: '/v5/registration/supplier-type'
		renderPage(req, res, 'v5/registration/check-answers', 'check-answers', {
			checkAnswersBackUrl,
			addressLines: getAddressLines(data),
			buyerTypeLabel: buyerTypeLabels[data.v5BuyerType] || '',
			supplierTypeLabels: selections(data.v5SupplierTypes).map(type => supplierTypeLabels[type] || type),
			devolvedNations: selections(data.v5DevolvedNations)
		})
	})

	return router
}
