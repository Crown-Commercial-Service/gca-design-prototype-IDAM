const path = require('path')

require('dotenv').config({ path: path.resolve(__dirname, '../../.env.local') })

const { findCompanyByNumber } = require('../services/companies-house')
const countries = require('../data/countries')

const text = value => typeof value === 'string' ? value.trim() : ''
const selections = value => (value === undefined ? [] : Array.isArray(value) ? value : [value])
	.filter(item => item !== '_unchecked')
const isUKPostcode = value => /^(GIR0AA|[A-Z][A-HJ-Y]?\d[A-Z\d]?\d[ABD-HJLNP-UW-Z]{2})$/i.test(value.replace(/\s+/g, ''))
const isEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

const sensitiveFields = [
	'password', 'confirm-password', 'loginPassword', 'emailCode', 'code',
	'authenticatorCode', 'loginTextCode', 'loginAuthenticatorCode'
]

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

const candidateServices = {
	'fleet-portal': { name: 'Fleet Portal', path: '/v4/candidates/fleet-portal', view: 'v4/candidates/fleet-portal', signedInField: 'v4FleetPortalSignedIn' },
	kahootz: { name: 'Kahootz', path: '/v4/candidates/kahootz', view: 'v4/candidates/kahootz', signedInField: 'v4KahootzSignedIn' },
	'digital-marketplace': { name: 'Digital Marketplace', path: '/v4/candidates/digital-marketplace', view: 'v4/candidates/digital-marketplace', signedInField: 'v4DigitalMarketplaceSignedIn' },
	'digital-foundation': { name: 'Digital Foundation', path: '/v4/candidates/digital-foundation', view: 'v4/candidates/digital-foundation', signedInField: 'v4DigitalFoundationSignedIn' },
	rmi: { name: 'RMI', path: '/v4/candidates/rmi', view: 'v4/candidates/rmi', signedInField: 'v4RmiSignedIn' },
	gca: { name: 'GCA', path: '/v4/candidates/gca', view: 'v4/candidates/gca', signedInField: 'v4GcaSignedIn' }
}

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
	'v4OrgRole', 'v4HasCompaniesHouseNumber', 'v4CompaniesHouseNumber',
	'v4Registry', 'v4RegistryNumber', 'v4RegisteredCountry',
	'v4NonUkRegistry', 'v4NonUkRegistryNumber', 'v4IdentifierRoute', 'v4BackToName',
	'v4OrganisationName', 'v4MatchChoice', 'v4JoinOrganisation', 'v4JoinConfirm', 'v4JoinUnderstand',
	'v4OrganisationEmail', 'v4AddressLine1', 'v4AddressLine2', 'v4AddressTown', 'v4AddressPostcode',
	'v4IntAddressLine1', 'v4IntAddressTown', 'v4IntAddressPostcode', 'v4IntAddressCountry',
	'v4AddressRoute', 'v4SupplierTypes', 'v4BuyerType', 'v4DevolvedRegulations', 'v4DevolvedNations'
]

const getData = req => {
	if (!req.session.data) req.session.data = {}
	return req.session.data
}

const resetJourney = data => {
	for (const field of journeyFields) delete data[field]
}

const completeCandidateJourney = data => {
	const service = candidateServices[data.v4CandidateService]
	if (!service) return null
	data[service.signedInField] = true
	delete data.v4CandidateService
	return service.path
}

const getAddressLines = data => {
	if (data.v4AddressRoute === 'non-uk') {
		return [
			data.v4IntAddressLine1, data.v4IntAddressTown,
			data.v4IntAddressPostcode, data.v4IntAddressCountry
		].filter(Boolean)
	}
	return [
		data.v4AddressLine1, data.v4AddressLine2, data.v4AddressTown,
		data.v4AddressPostcode, 'United Kingdom'
	].filter(Boolean)
}

module.exports = router => {
	// The Prototype Kit stores POST bodies before these routes run.
	router.use((req, res, next) => {
		if (req.method !== 'POST') return next()
		if (!/^\/v4\/registration\/one-login\//.test(req.path)) return next()
		const data = getData(req)
		for (const field of sensitiveFields) {
			delete data[field]
			if (res.locals.data) delete res.locals.data[field]
		}
		next()
	})

	const renderPage = (req, res, view, pageId, additionalData = {}) => {
		const data = getData(req)
		const phoneEnding = data.phoneNumber ? String(data.phoneNumber).slice(-4) : '1234'
		if (!Array.isArray(data.v4Organisations)) data.v4Organisations = []

		res.render(view, {
			version: 'v4',
			pageId,
			data,
			phoneEnding,
			errors: {},
			errorList: [],
			countryItems: countries,
			matchingOrganisations,
			registries,
			...additionalData
		})
	}

	const renderValidationErrors = (req, res, view, pageId, messages, inputIds = {}) => {
		const errors = {}
		const errorList = []
		for (const [field, message] of Object.entries(messages)) {
			errors[field] = { text: message }
			errorList.push({ text: message, href: `#${inputIds[field] || field}` })
		}
		return renderPage(req, res, view, pageId, { errors, errorList })
	}

	// Entry points
	router.get('/v4', (req, res) => renderPage(req, res, 'v4/index', 'home'))
	router.get('/v4/search', (req, res) => res.redirect('/v4'))
	router.get('/v4/candidate-email', (req, res) => {
		const slug = req.query.service
		if (typeof slug !== 'string' || !Object.hasOwn(candidateServices, slug)) {
			return res.status(404).send('Candidate service not found')
		}
		renderPage(req, res, 'v4/candidate-email', 'candidate-email', { candidateService: candidateServices[slug] })
	})

	router.get('/v4/sign-out', (req, res) => {
		const data = getData(req)
		delete data.v4SignedIn
		delete data.v4CandidateService
		delete data.v4CandidateOrigin
		delete req.session.v4RegistrationSuccess
		for (const service of Object.values(candidateServices)) delete data[service.signedInField]
		res.redirect('/v4')
	})

	for (const [slug, service] of Object.entries(candidateServices)) {
		const servicePath = `/v4/candidates/${slug}`
		router.get(servicePath, (req, res) => renderPage(req, res, service.view, slug))
		router.get([`${servicePath}/login`, `${servicePath}/register`, `${servicePath}/start`], (req, res) => {
			const data = getData(req)
			data.v4CandidateService = slug
			data.v4CandidateOrigin = slug
			res.redirect('/v4/registration/one-login/sign-up-start')
		})
		router.get(`${servicePath}/launch`, (req, res) => {
			getData(req)[service.signedInField] = true
			res.redirect(servicePath)
		})
		router.get(`${servicePath}/sign-out`, (req, res) => {
			const data = getData(req)
			delete data[service.signedInField]
			delete data.v4CandidateService
			delete data.v4CandidateOrigin
			res.redirect(servicePath)
		})
	}

	const digitalFoundationFrameworks = [
		'facilities-management/RM6232',
		'management-consultancy/RM6309',
		'legal-panel-for-government/RM6360',
		'supply-teachers/RM6376',
		'facilities-management/RM6378',
		'legal-services/RM6374'
	]
	for (const framework of digitalFoundationFrameworks) {
		const frameworkId = framework.split('/')[1].toLowerCase()
		router.get([
			`/v4/candidates/digital-foundation/${framework}`,
			`/v4/candidates/digital-foundation/${framework}/start`
		], (req, res) => renderPage(req, res, `v4/candidates/digital-foundation/${frameworkId}`, frameworkId))
	}

	router.get('/v4/candidates/digital-marketplace/suppliers/supply', (req, res) => {
		renderPage(req, res, 'v4/candidates/digital-marketplace/supply', 'digital-marketplace-supply')
	})
	router.get('/v4/candidates/digital-marketplace/suppliers/create/start', (req, res) => {
		const data = getData(req)
		data.v4CandidateService = 'digital-marketplace'
		data.v4CandidateOrigin = 'digital-marketplace'
		res.redirect('/v4/registration/one-login/sign-up-start')
	})

	// GOV.UK One Login journey (reused from v3)
	router.get('/v4/registration/one-login/:page', (req, res, next) => {
		const pages = ['sign-up-start', 'create-email', 'verify-email', 'create-password',
			'get-security-codes', 'mobile-phone', 'check-your-phone', 'authenticator-app',
			'account-created', 'login-email', 'login-password', 'login-check-your-phone',
			'login-second-factor', 'check-phone', 'authenticator-code', 'signed-in',
			'reset-password-check-email', 'reset-password-check-phone', 'reset-password']
		if (!pages.includes(req.params.page)) return next()
		renderPage(req, res, `v4/registration/one-login/${req.params.page}`, req.params.page)
	})

	router.post('/v4/registration/one-login/sign-up-start', (req, res) => {
		const data = getData(req)
		data.accountAction = (req.body || {}).accountAction
		res.redirect(`/v4/registration/one-login/${data.accountAction === 'sign-in' ? 'login-email' : 'create-email'}`)
	})

	router.post('/v4/registration/one-login/create-email', (req, res) => {
		const data = getData(req)
		data.email = text((req.body || {}).email)
		data.v4Email = data.email
		res.redirect('/v4/registration/one-login/verify-email')
	})

	router.post('/v4/registration/one-login/verify-email', (req, res) => {
		delete getData(req).emailCode
		res.redirect('/v4/registration/one-login/create-password')
	})

	router.post('/v4/registration/one-login/create-password', (req, res) => {
		const data = getData(req)
		delete data.password
		delete data['confirm-password']
		res.redirect('/v4/registration/one-login/get-security-codes')
	})

	router.post('/v4/registration/one-login/get-security-codes', (req, res) => {
		const data = getData(req)
		data.mfaOptions = (req.body || {}).mfaOptions
		res.redirect(`/v4/registration/one-login/${data.mfaOptions === 'AUTH_APP' ? 'authenticator-app' : 'mobile-phone'}`)
	})

	router.post('/v4/registration/one-login/mobile-phone', (req, res) => {
		const data = getData(req)
		data.phoneNumber = text((req.body || {}).phoneNumber)
		res.redirect('/v4/registration/one-login/check-your-phone')
	})

	router.post('/v4/registration/one-login/check-your-phone', (req, res) => {
		delete getData(req).code
		res.redirect('/v4/registration/one-login/account-created')
	})

	router.post('/v4/registration/one-login/authenticator-app', (req, res) => {
		delete getData(req).authenticatorCode
		res.redirect('/v4/registration/one-login/account-created')
	})

	router.post('/v4/registration/one-login/account-created', (req, res) => {
		const data = getData(req)
		data.v4SignedIn = true
		res.redirect('/v4/registration/privacy-notice')
	})

	// One Login sign in path
	router.post('/v4/registration/one-login/login-email', (req, res) => {
		const data = getData(req)
		data.email = text((req.body || {}).email)
		data.v4Email = data.email
		res.redirect('/v4/registration/one-login/login-password')
	})

	router.post('/v4/registration/one-login/login-password', (req, res) => {
		delete getData(req).loginPassword
		res.redirect('/v4/registration/one-login/login-check-your-phone')
	})

	router.post('/v4/registration/one-login/login-check-your-phone', (req, res) => {
		delete getData(req).code
		res.redirect('/v4/registration/one-login/signed-in')
	})

	router.post('/v4/registration/one-login/signed-in', (req, res) => {
		const data = getData(req)
		data.v4SignedIn = true
		const candidateDestination = completeCandidateJourney(data)
		if (candidateDestination) return res.redirect(candidateDestination)
		if (data.v4ReturningUser) return res.redirect('/v4/my-notices')
		res.redirect('/v4/registration/privacy-notice')
	})

	// Back in the service: privacy notice and name
	router.get('/v4/registration/privacy-notice', (req, res) => renderPage(req, res, 'v4/registration/privacy-notice', 'privacy-notice'))
	router.post('/v4/registration/privacy-notice', (req, res) => {
		const data = getData(req)
		if (selections((req.body || {}).v4PrivacyAgreed).indexOf('yes') === -1) {
			delete data.v4PrivacyAgreed
			return renderValidationErrors(req, res, 'v4/registration/privacy-notice', 'privacy-notice',
				{ v4PrivacyAgreed: 'You must read and agree to the privacy notice to continue' })
		}
		data.v4PrivacyAgreed = 'yes'
		res.redirect('/v4/registration/enter-your-name')
	})

	router.get('/v4/registration/enter-your-name', (req, res) => renderPage(req, res, 'v4/registration/enter-your-name', 'enter-your-name'))
	router.post('/v4/registration/enter-your-name', (req, res) => {
		const data = getData(req)
		data.v4FirstName = text((req.body || {}).v4FirstName)
		data.v4LastName = text((req.body || {}).v4LastName)
		const errors = {}
		if (!data.v4FirstName) errors.v4FirstName = 'Enter your first name'
		if (!data.v4LastName) errors.v4LastName = 'Enter your last name'
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'v4/registration/enter-your-name', 'enter-your-name', errors)
		}
		data.v4ReturningUser = true
		res.redirect('/v4/my-account')
	})

	// My account
	router.get('/v4/my-account', (req, res) => {
		const data = getData(req)
		if (!data.v4SignedIn) return res.redirect('/v4/registration/one-login/sign-up-start')
		const candidateService = candidateServices[data.v4CandidateOrigin]
		const completedCandidateService = candidateServices[req.session.v4RegistrationSuccess]
		delete req.session.v4RegistrationSuccess
		renderPage(req, res, 'v4/my-account', 'my-account', { candidateService, completedCandidateService })
	})

	// My notices
	router.get('/v4/my-notices', (req, res) => {
		const data = getData(req)
		if (!data.v4SignedIn) return res.redirect('/v4/registration/one-login/sign-up-start')
		renderPage(req, res, 'v4/my-notices', 'my-notices')
	})

	// Organisation registration journey
	router.get('/v4/registration/organisation-type', (req, res) => renderPage(req, res, 'v4/registration/organisation-type', 'organisation-type'))
	router.post('/v4/registration/organisation-type', (req, res) => {
		const data = getData(req)
		const role = (req.body || {}).v4OrgRole
		if (!['buyer', 'supplier'].includes(role)) {
			delete data.v4OrgRole
			return renderValidationErrors(req, res, 'v4/registration/organisation-type', 'organisation-type',
				{ v4OrgRole: 'Select what you want to register your organisation as' })
		}
		resetJourney(data)
		data.v4OrgRole = role
		res.redirect('/v4/registration/companies-house-number')
	})

	router.get('/v4/registration/companies-house-number', (req, res) => renderPage(req, res, 'v4/registration/companies-house-number', 'companies-house-number'))
	router.post('/v4/registration/companies-house-number', async (req, res) => {
		const data = getData(req)
		const answer = (req.body || {}).v4HasCompaniesHouseNumber
		const number = text((req.body || {}).v4CompaniesHouseNumber)
		if (!['yes', 'no'].includes(answer)) {
			return renderValidationErrors(req, res, 'v4/registration/companies-house-number', 'companies-house-number',
				{ v4HasCompaniesHouseNumber: 'Select yes if your organisation has a Companies House number' })
		}
		if (answer === 'yes') {
			if (!number) {
				return renderValidationErrors(req, res, 'v4/registration/companies-house-number', 'companies-house-number',
					{ v4CompaniesHouseNumber: 'Enter your Companies House number' })
			}
			if (!/^[A-Z0-9]{8}$/i.test(number.replace(/\s+/g, ''))) {
				return renderValidationErrors(req, res, 'v4/registration/companies-house-number', 'companies-house-number',
					{ v4CompaniesHouseNumber: 'Enter a Companies House number in the correct format, like 12345678, SC123456 or SL12345A' })
			}
			data.v4HasCompaniesHouseNumber = answer
			data.v4CompaniesHouseNumber = number.replace(/\s+/g, '').toUpperCase()
			try {
				const company = await findCompanyByNumber(data.v4CompaniesHouseNumber)
				if (!company) {
					return renderValidationErrors(req, res, 'v4/registration/companies-house-number', 'companies-house-number',
						{ v4CompaniesHouseNumber: 'No company found with this Companies House number. Check the number and try again' })
				}
				const address = company.address || {}
				data.v4OrganisationName = company.name
				data.v4AddressLine1 = [
					text(address.care_of) && `c/o ${text(address.care_of)}`,
					text(address.po_box) && `PO Box ${text(address.po_box)}`,
					text(address.address_line_1)
				].filter(Boolean).join(', ')
				data.v4AddressLine2 = text(address.address_line_2)
				data.v4AddressTown = text(address.locality || address.region)
				data.v4AddressPostcode = text(address.postal_code)
			} catch (error) {
				console.error('Companies House lookup failed:', error.code || error.message)
				const message = error.code === 'COMPANIES_HOUSE_HTTP_429'
					? 'The Companies House service is busy. Try again later.'
					: 'We could not retrieve company details just now. Try again later.'
				return renderPage(req, res, 'v4/registration/companies-house-number', 'companies-house-number', {
					serviceError: message
				})
			}
			data.v4IdentifierRoute = 'companies-house'
			data.v4BackToName = '/v4/registration/companies-house-number'
			delete data.v4Registry
			delete data.v4RegistryNumber
			return res.redirect('/v4/registration/organisation-name')
		}
		data.v4HasCompaniesHouseNumber = answer
		delete data.v4CompaniesHouseNumber
		res.redirect('/v4/registration/registries')
	})

	router.get('/v4/registration/registries', (req, res) => renderPage(req, res, 'v4/registration/registries', 'registries'))
	router.post('/v4/registration/registries', (req, res) => {
		const data = getData(req)
		const registry = (req.body || {}).v4Registry
		const numbers = (req.body || {}).v4RegistryNumber
		const index = registries.indexOf(registry)
		const number = text(Array.isArray(numbers) ? numbers[index] : numbers)
		data.v4Registry = registry
		data.v4RegistryNumber = registry === 'none' ? '' : number
		if (!registry) {
			return renderValidationErrors(req, res, 'v4/registration/registries', 'registries',
				{ v4Registry: 'Select a registry, or select none apply' })
		}
		if (registry !== 'none' && !number) {
			return renderValidationErrors(req, res, 'v4/registration/registries', 'registries',
				{ v4RegistryNumber: 'Enter the registration number' }, { v4RegistryNumber: `v4RegistryNumber-${index + 1}` })
		}
		data.v4IdentifierRoute = registry === 'none' ? 'ppon' : 'registry'
		data.v4BackToName = '/v4/registration/registries'
		res.redirect('/v4/registration/organisation-name')
	})

	router.get('/v4/registration/where-registered', (req, res) => renderPage(req, res, 'v4/registration/where-registered', 'where-registered'))
	router.post('/v4/registration/where-registered', (req, res) => {
		const data = getData(req)
		const country = text((req.body || {}).v4RegisteredCountry)
		if (!country) {
			return renderValidationErrors(req, res, 'v4/registration/where-registered', 'where-registered',
				{ v4RegisteredCountry: 'Select where your organisation is registered' })
		}
		data.v4RegisteredCountry = country
		res.redirect('/v4/registration/organisation-registry')
	})

	router.get('/v4/registration/organisation-registry', (req, res) => renderPage(req, res, 'v4/registration/organisation-registry', 'organisation-registry'))
	router.post('/v4/registration/organisation-registry', (req, res) => {
		const data = getData(req)
		const registry = (req.body || {}).v4NonUkRegistry
		const number = text((req.body || {}).v4NonUkRegistryNumber)
		if (!registry) {
			return renderValidationErrors(req, res, 'v4/registration/organisation-registry', 'organisation-registry',
				{ v4NonUkRegistry: "Select your organisation's registry" })
		}
		if (!number) {
			return renderValidationErrors(req, res, 'v4/registration/organisation-registry', 'organisation-registry',
				{ v4NonUkRegistryNumber: 'Enter the registration number' })
		}
		data.v4IdentifierRoute = 'non-uk-registry'
		data.v4BackToName = '/v4/registration/organisation-registry'
		res.redirect('/v4/registration/organisation-name')
	})

	router.get('/v4/registration/organisation-name', (req, res) => renderPage(req, res, 'v4/registration/organisation-name', 'organisation-name'))
	router.post('/v4/registration/organisation-name', (req, res) => {
		const data = getData(req)
		data.v4OrganisationName = text((req.body || {}).v4OrganisationName)
		if (!data.v4OrganisationName) {
			return renderValidationErrors(req, res, 'v4/registration/organisation-name', 'organisation-name',
				{ v4OrganisationName: "Enter your organisation's name" })
		}
		res.redirect('/v4/registration/matches-found')
	})

	router.get('/v4/registration/matches-found', (req, res) => renderPage(req, res, 'v4/registration/matches-found', 'matches-found'))
	router.post('/v4/registration/matches-found', (req, res) => {
		const data = getData(req)
		const choice = (req.body || {}).v4MatchChoice
		if (!choice) {
			return renderValidationErrors(req, res, 'v4/registration/matches-found', 'matches-found',
				{ v4MatchChoice: 'Select the organisation you want to register, or an organisation to request to join' })
		}
		if (choice.startsWith('join:')) {
			data.v4JoinOrganisation = choice.slice(5)
			delete data.v4JoinConfirm
			delete data.v4JoinUnderstand
			return res.redirect('/v4/registration/join-request')
		}
		res.redirect('/v4/registration/organisation-email')
	})

	router.get('/v4/registration/join-request', (req, res) => {
		const data = getData(req)
		if (!data.v4JoinOrganisation) return res.redirect('/v4/registration/matches-found')
		renderPage(req, res, 'v4/registration/join-request', 'join-request')
	})
	router.post('/v4/registration/join-request', (req, res) => {
		const data = getData(req)
		const confirm = (req.body || {}).v4JoinConfirm
		const understand = selections((req.body || {}).v4JoinUnderstand).indexOf('yes') !== -1
		const errors = {}
		if (!['yes', 'no'].includes(confirm)) {
			errors.v4JoinConfirm = `Select yes if you want to send a request to join ${data.v4JoinOrganisation}`
		}
		if (confirm !== 'no' && !understand) {
			errors.v4JoinUnderstand = 'Confirm you understand your name and email address will be shared with this organisation'
		}
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'v4/registration/join-request', 'join-request', errors)
		}
		if (confirm === 'no') return res.redirect('/v4/registration/matches-found')
		if (!Array.isArray(data.v4Organisations)) data.v4Organisations = []
		data.v4Organisations.push({ name: data.v4JoinOrganisation, role: data.v4OrgRole || 'supplier', status: 'pending' })
		res.redirect('/v4/registration/join-request-sent')
	})

	router.get('/v4/registration/join-request-sent', (req, res) => renderPage(req, res, 'v4/registration/join-request-sent', 'join-request-sent'))

	router.get('/v4/registration/organisation-email', (req, res) => renderPage(req, res, 'v4/registration/organisation-email', 'organisation-email'))
	router.post('/v4/registration/organisation-email', (req, res) => {
		const data = getData(req)
		data.v4OrganisationEmail = text((req.body || {}).v4OrganisationEmail)
		if (!data.v4OrganisationEmail) {
			return renderValidationErrors(req, res, 'v4/registration/organisation-email', 'organisation-email',
				{ v4OrganisationEmail: "Enter your organisation's email address" })
		}
		if (!isEmail(data.v4OrganisationEmail)) {
			return renderValidationErrors(req, res, 'v4/registration/organisation-email', 'organisation-email',
				{ v4OrganisationEmail: 'Enter an email address in the correct format, like name@example.com' })
		}
		res.redirect('/v4/registration/organisation-address')
	})

	const redirectAfterAddress = (req, res) => {
		const data = getData(req)
		res.redirect(data.v4OrgRole === 'buyer' ? '/v4/registration/buyer-type' : '/v4/registration/supplier-type')
	}

	router.get('/v4/registration/organisation-address', (req, res) => renderPage(req, res, 'v4/registration/organisation-address', 'organisation-address'))
	router.post('/v4/registration/organisation-address', (req, res) => {
		const data = getData(req)
		data.v4AddressLine1 = text((req.body || {}).v4AddressLine1)
		data.v4AddressLine2 = text((req.body || {}).v4AddressLine2)
		data.v4AddressTown = text((req.body || {}).v4AddressTown)
		data.v4AddressPostcode = text((req.body || {}).v4AddressPostcode)
		const errors = {}
		if (!data.v4AddressLine1) errors.v4AddressLine1 = 'Enter address line 1, typically the building and street'
		if (!data.v4AddressTown) errors.v4AddressTown = 'Enter town or city'
		if (!data.v4AddressPostcode) {
			errors.v4AddressPostcode = 'Enter postcode'
		} else if (!isUKPostcode(data.v4AddressPostcode)) {
			errors.v4AddressPostcode = 'Enter a full UK postcode'
		}
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'v4/registration/organisation-address', 'organisation-address', errors)
		}
		data.v4AddressRoute = 'uk'
		redirectAfterAddress(req, res)
	})

	router.get('/v4/registration/organisation-address-non-uk', (req, res) => renderPage(req, res, 'v4/registration/organisation-address-non-uk', 'organisation-address-non-uk'))
	router.post('/v4/registration/organisation-address-non-uk', (req, res) => {
		const data = getData(req)
		data.v4IntAddressLine1 = text((req.body || {}).v4IntAddressLine1)
		data.v4IntAddressTown = text((req.body || {}).v4IntAddressTown)
		data.v4IntAddressPostcode = text((req.body || {}).v4IntAddressPostcode)
		data.v4IntAddressCountry = text((req.body || {}).v4IntAddressCountry)
		const errors = {}
		if (!data.v4IntAddressLine1) errors.v4IntAddressLine1 = 'Enter address line 1, typically the building and street'
		if (!data.v4IntAddressTown) errors.v4IntAddressTown = 'Enter town or city'
		if (!data.v4IntAddressCountry) errors.v4IntAddressCountry = 'Select country'
		if (Object.keys(errors).length) {
			return renderValidationErrors(req, res, 'v4/registration/organisation-address-non-uk', 'organisation-address-non-uk', errors)
		}
		data.v4AddressRoute = 'non-uk'
		redirectAfterAddress(req, res)
	})

	router.get('/v4/registration/supplier-type', (req, res) => renderPage(req, res, 'v4/registration/supplier-type', 'supplier-type'))
	router.post('/v4/registration/supplier-type', (req, res) => {
		const data = getData(req)
		let chosen = selections((req.body || {}).v4SupplierTypes)
		if (chosen.includes('none')) chosen = ['none']
		data.v4SupplierTypes = chosen
		if (!chosen.length) {
			return renderValidationErrors(req, res, 'v4/registration/supplier-type', 'supplier-type',
				{ v4SupplierTypes: 'Select which best describes your organisation, or select none apply' })
		}
		res.redirect('/v4/registration/check-your-answers')
	})

	router.get('/v4/registration/buyer-type', (req, res) => renderPage(req, res, 'v4/registration/buyer-type', 'buyer-type'))
	router.post('/v4/registration/buyer-type', (req, res) => {
		const data = getData(req)
		const type = (req.body || {}).v4BuyerType
		if (!buyerTypeLabels[type]) {
			return renderValidationErrors(req, res, 'v4/registration/buyer-type', 'buyer-type',
				{ v4BuyerType: 'Select your buyer organisation type' })
		}
		data.v4BuyerType = type
		res.redirect('/v4/registration/devolved-regulations')
	})

	router.get('/v4/registration/devolved-regulations', (req, res) => renderPage(req, res, 'v4/registration/devolved-regulations', 'devolved-regulations'))
	router.post('/v4/registration/devolved-regulations', (req, res) => {
		const data = getData(req)
		const answer = (req.body || {}).v4DevolvedRegulations
		if (!['yes', 'no'].includes(answer)) {
			return renderValidationErrors(req, res, 'v4/registration/devolved-regulations', 'devolved-regulations',
				{ v4DevolvedRegulations: 'Select yes if devolved nation regulations apply to your organisation' })
		}
		data.v4DevolvedRegulations = answer
		if (answer === 'no') {
			delete data.v4DevolvedNations
			return res.redirect('/v4/registration/check-your-answers')
		}
		res.redirect('/v4/registration/devolved-nations')
	})

	router.get('/v4/registration/devolved-nations', (req, res) => renderPage(req, res, 'v4/registration/devolved-nations', 'devolved-nations'))
	router.post('/v4/registration/devolved-nations', (req, res) => {
		const data = getData(req)
		const chosen = selections((req.body || {}).v4DevolvedNations)
		data.v4DevolvedNations = chosen
		if (!chosen.length) {
			return renderValidationErrors(req, res, 'v4/registration/devolved-nations', 'devolved-nations',
				{ v4DevolvedNations: 'Select which devolved nation regulations apply' })
		}
		res.redirect('/v4/registration/check-your-answers')
	})

	router.get('/v4/registration/check-your-answers', (req, res) => {
		const data = getData(req)
		const checkAnswersBackUrl = data.v4OrgRole === 'buyer'
			? (data.v4DevolvedRegulations === 'yes' ? '/v4/registration/devolved-nations' : '/v4/registration/devolved-regulations')
			: '/v4/registration/supplier-type'
		renderPage(req, res, 'v4/registration/check-your-answers', 'check-your-answers', {
			checkAnswersBackUrl,
			addressLines: getAddressLines(data),
			buyerTypeLabel: buyerTypeLabels[data.v4BuyerType] || '',
			supplierTypeLabels: selections(data.v4SupplierTypes).map(type => supplierTypeLabels[type] || type),
			devolvedNations: selections(data.v4DevolvedNations)
		})
	})
	router.post('/v4/registration/check-your-answers', (req, res) => {
		const data = getData(req)
		if (!Array.isArray(data.v4Organisations)) data.v4Organisations = []
		data.v4Organisations.push({
			name: data.v4OrganisationName || 'Your organisation',
			role: data.v4OrgRole || 'supplier',
			status: 'active'
		})
		resetJourney(data)
		const candidateSlug = data.v4CandidateService
		if (completeCandidateJourney(data)) {
			req.session.v4RegistrationSuccess = candidateSlug
			delete data.v4CandidateOrigin
		}
		res.redirect('/v4/my-account')
	})

	// Organisation home and external services
	router.get('/v4/organisation-home', (req, res) => {
		const data = getData(req)
		const organisations = Array.isArray(data.v4Organisations) ? data.v4Organisations : []
		const index = Number.parseInt(req.query.org, 10)
		const organisation = organisations[index] ||
			organisations.filter(org => org.status === 'active').pop() ||
			{ name: 'A.ANDERTON CONSULTANCY LTD', role: 'supplier', status: 'active' }
		renderPage(req, res, 'v4/organisation-home', 'organisation-home', { organisation })
	})

	router.get('/v4/services', (req, res) => renderPage(req, res, 'v4/services', 'services'))
	router.get('/v4/find-a-grant', (req, res) => renderPage(req, res, 'v4/find-a-grant', 'find-a-grant'))
}
